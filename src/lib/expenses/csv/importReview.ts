import type { Db, Statement } from '../../db/types';
import type { Ymd } from '../../format/dates';
import type { SpendingCategory } from '../../spending/category';
import { ACCOUNT_GONE, ExpenseRuleError, latestCategoryForMerchant } from '../expenses';
import { unreadableDatesText } from '../expensesView';
import type { CsvRow, ParsedCsv } from './parseBankCsv';

export const ALREADY_IMPORTED = 'All transactions in this file have already been imported.';

export const NO_TRANSACTIONS = 'No transactions were found in this file.';

export interface NewImportRow extends CsvRow {
	category: SpendingCategory | null;
}

export interface ImportMatch {
	expenseId: number;
	expenseMerchant: string;
	expenseDate: Ymd;
	csvMerchant: string;
	csvDate: Ymd;
	amount: number;
	referenceNumber: string;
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

/** Design steps 10 to 12: drop stored references, match hand entries by amount, guess categories. Reads only. */
export async function buildReview(
	db: Db,
	accountId: number,
	parsed: Extract<ParsedCsv, { ok: true }>
): Promise<ImportReview> {
	const references = await storedReferences(db, accountId);
	const pool = await db.select<{ id: number; merchant: string; amount: number; date: Ymd }>(
		'SELECT id, merchant, amount, date FROM expenses WHERE expense_account_id = ? AND is_imported = 0 ORDER BY id',
		[accountId]
	);
	const used = new Set<number>();
	const newRows: NewImportRow[] = [];
	const matches: ImportMatch[] = [];
	const guesses = new Map<string, SpendingCategory | null>();

	for (const row of parsed.rows) {
		if (references.has(row.referenceNumber)) continue;
		const entry = pool.find((e) => !used.has(e.id) && e.amount === row.cents);
		if (entry) {
			used.add(entry.id);
			matches.push({
				expenseId: entry.id,
				expenseMerchant: entry.merchant,
				expenseDate: entry.date,
				csvMerchant: row.merchant,
				csvDate: row.date,
				amount: row.cents,
				referenceNumber: row.referenceNumber
			});
			continue;
		}
		if (!guesses.has(row.merchant)) guesses.set(row.merchant, await latestCategoryForMerchant(db, row.merchant));
		newRows.push({ ...row, category: guesses.get(row.merchant) ?? null });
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
	const freshMatches = matches.filter((m) => !references.has(m.referenceNumber));

	const statements: Statement[] = [
		...fresh.map((r) => ({
			sql: `INSERT INTO expenses (expense_account_id, merchant, amount, category, date, is_imported, reference_number)
				VALUES (?, ?, ?, ?, ?, 1, ?)`,
			params: [accountId, r.merchant, r.cents, r.category, r.date, r.referenceNumber]
		})),
		...freshMatches.map((m) => ({
			sql: `UPDATE expenses SET is_imported = 1, reference_number = ?, updated_at = CURRENT_TIMESTAMP
				WHERE id = ? AND expense_account_id = ? AND is_imported = 0 AND amount = ?`,
			params: [m.referenceNumber, m.expenseId, accountId, m.amount]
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
