import type { Db, Statement } from '../../db/types';
import { daysBetween, type Ymd } from '../../format/dates';
import type { SpendingCategory } from '../../spending/category';
import { ACCOUNT_GONE, ExpenseRuleError, latestCategoryForMerchant } from '../expenses';
import { unreadableDatesText } from '../expensesView';
import type { CsvRow, ParsedCsv } from './parseBankCsv';

export const ALREADY_IMPORTED = 'All transactions in this file have already been imported.';

export const NO_TRANSACTIONS = 'No transactions were found in this file.';

/** How far apart a hand entry and a bank row can be dated and still match: room for weekends and slow posting. */
export const MATCH_WINDOW_DAYS = 7;

export interface NewImportRow extends CsvRow {
	category: SpendingCategory | null;
}

export interface ImportMatch {
	expenseId: number;
	expenseMerchant: string;
	expenseDate: Ymd;
	/** The bank row, ready to import as new if the match is turned down. */
	row: NewImportRow;
	/** How many of the review's new rows come before this one in the file. */
	newRowsBefore: number;
}

interface HandEntry {
	id: number;
	merchant: string;
	amount: number;
	date: Ymd;
}

export interface ImportReview {
	newRows: NewImportRow[];
	matches: ImportMatch[];
	feedback: string | null;
}

export interface ImportResult {
	imported: number;
	matched: number;
	skipped: number;
}

async function storedReferences(db: Db, accountId: number): Promise<Set<string>> {
	const rows = await db.select<{ reference_number: string }>(
		'SELECT reference_number FROM expenses WHERE expense_account_id = ? AND reference_number IS NOT NULL',
		[accountId]
	);
	return new Set(rows.map((r) => r.reference_number));
}

/**
 * Pairs each row with at most one hand entry of the same amount, dated within the window. The closest dates pair
 * first; ties go to the earlier row, then to the entry added first (`pool` is in id order).
 */
function matchEntries(rows: CsvRow[], pool: HandEntry[]): Map<CsvRow, HandEntry> {
	const pairs = rows.flatMap((row) =>
		pool
			.filter((entry) => entry.amount === row.cents)
			.map((entry) => ({ row, entry, days: daysBetween(entry.date, row.date) }))
			.filter(({ days }) => days <= MATCH_WINDOW_DAYS)
	);
	// The sort is stable, so ties keep the order above.
	pairs.sort((a, b) => a.days - b.days);
	const matched = new Map<CsvRow, HandEntry>();
	const used = new Set<HandEntry>();
	for (const { row, entry } of pairs) {
		if (matched.has(row) || used.has(entry)) continue;
		matched.set(row, entry);
		used.add(entry);
	}
	return matched;
}

/** Drops rows already imported, matches the rest to hand entries, and guesses categories. Reads only. */
export async function buildReview(
	db: Db,
	accountId: number,
	parsed: Extract<ParsedCsv, { ok: true }>
): Promise<ImportReview> {
	const references = await storedReferences(db, accountId);
	const pool = await db.select<HandEntry>(
		'SELECT id, merchant, amount, date FROM expenses WHERE expense_account_id = ? AND is_imported = 0 ORDER BY id',
		[accountId]
	);
	const rows = parsed.rows.filter((row) => !references.has(row.referenceNumber));
	const matched = matchEntries(rows, pool);
	const newRows: NewImportRow[] = [];
	const matches: ImportMatch[] = [];
	const guesses = new Map<string, SpendingCategory | null>();

	for (const csvRow of rows) {
		if (!guesses.has(csvRow.merchant)) {
			guesses.set(csvRow.merchant, await latestCategoryForMerchant(db, csvRow.merchant));
		}
		const row = { ...csvRow, category: guesses.get(csvRow.merchant) ?? null };
		const entry = matched.get(csvRow);
		if (!entry) {
			newRows.push(row);
			continue;
		}
		matches.push({
			expenseId: entry.id,
			expenseMerchant: entry.merchant,
			expenseDate: entry.date,
			row,
			newRowsBefore: newRows.length
		});
	}

	let feedback: string | null = null;
	if (parsed.unreadableDates > 0) feedback = unreadableDatesText(parsed.unreadableDates);
	else if (newRows.length === 0 && matches.length === 0) {
		feedback = parsed.passedFilters > 0 ? ALREADY_IMPORTED : NO_TRANSACTIONS;
	}
	return { newRows, matches, feedback };
}

/** Writes the approved rows and matches in one transaction, after re-checking what another Mac may have changed. */
export async function importReviewed(
	db: Db,
	accountId: number,
	rows: NewImportRow[],
	matches: ImportMatch[]
): Promise<ImportResult> {
	const account = await db.select('SELECT id FROM expense_accounts WHERE id = ?', [accountId]);
	if (account.length === 0) throw new ExpenseRuleError(ACCOUNT_GONE);

	const references = await storedReferences(db, accountId);
	const fresh = rows.filter((r) => !references.has(r.referenceNumber));
	const freshMatches = matches.filter((m) => !references.has(m.row.referenceNumber));

	const statements: Statement[] = [
		...fresh.map((r) => ({
			sql: `INSERT INTO expenses (expense_account_id, merchant, amount, category, date, is_imported, reference_number)
				VALUES (?, ?, ?, ?, ?, 1, ?)`,
			params: [accountId, r.merchant, r.cents, r.category, r.date, r.referenceNumber]
		})),
		...freshMatches.map((m) => ({
			sql: `UPDATE expenses SET is_imported = 1, reference_number = ?, updated_at = CURRENT_TIMESTAMP
				WHERE id = ? AND expense_account_id = ? AND is_imported = 0 AND amount = ?`,
			params: [m.row.referenceNumber, m.expenseId, accountId, m.row.cents]
		}))
	];
	const results = statements.length === 0 ? [] : await db.transaction(statements);
	const matched = results.slice(fresh.length).filter((r) => r.rowsAffected > 0).length;
	return {
		imported: fresh.length,
		matched,
		skipped: rows.length - fresh.length + (matches.length - matched)
	};
}
