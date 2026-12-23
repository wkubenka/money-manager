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

const byDate = (a: { date: Ymd }, b: { date: Ymd }) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/**
 * Pairs rows and entries of one amount, dated within the window: as many pairs as possible, then the fewest days
 * apart in total. Taking the closest dates first isn't enough: in a run of same-amount purchases that posted late,
 * each row would take the next purchase's entry, and the last row would be left over and imported a second time.
 * In date order the best pairs never cross, so each step pairs the next two or skips one. Ties go to the earlier
 * date; equal dates keep the order they came in.
 */
function pairByDate(rows: CsvRow[], entries: HandEntry[]): [CsvRow, HandEntry][] {
	const r = [...rows].sort(byDate);
	const e = [...entries].sort(byDate);
	// Worth more than all the days any set of pairs could add up to, so one more pair always wins.
	const perPair = MATCH_WINDOW_DAYS * Math.min(r.length, e.length) + 1;
	const worth = (i: number, j: number) => {
		const days = daysBetween(r[i].date, e[j].date);
		return days <= MATCH_WINDOW_DAYS ? perPair - days : -Infinity;
	};
	// best[i][j]: the most that rows from i on and entries from j on can be worth.
	const best = Array.from({ length: r.length + 1 }, () => new Array<number>(e.length + 1).fill(0));
	for (let i = r.length - 1; i >= 0; i--) {
		for (let j = e.length - 1; j >= 0; j--) {
			best[i][j] = Math.max(worth(i, j) + best[i + 1][j + 1], best[i + 1][j], best[i][j + 1]);
		}
	}
	const pairs: [CsvRow, HandEntry][] = [];
	let i = 0;
	let j = 0;
	while (i < r.length && j < e.length) {
		if (best[i][j] === worth(i, j) + best[i + 1][j + 1]) pairs.push([r[i++], e[j++]]);
		else if (best[i][j] === best[i + 1][j]) i++;
		else j++;
	}
	return pairs;
}

/** The hand entry each row matches, if any. `pool` is in id order. */
function matchEntries(rows: CsvRow[], pool: HandEntry[]): Map<CsvRow, HandEntry> {
	const amounts = new Set(pool.map((entry) => entry.amount));
	return new Map(
		[...amounts].flatMap((amount) =>
			pairByDate(
				rows.filter((row) => row.cents === amount),
				pool.filter((entry) => entry.amount === amount)
			)
		)
	);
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
