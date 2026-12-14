import type { Db } from '../db/types';
import type { Ymd } from '../format/dates';
import type { SpendingCategory } from '../spending/category';

export interface Expense {
	id: number;
	accountId: number;
	merchant: string;
	amount: number;
	category: SpendingCategory | null;
	date: Ymd;
	isImported: boolean;
	referenceNumber: string | null;
}

export interface NewExpense {
	accountId: number;
	merchant: string;
	amount: number;
	category: SpendingCategory;
	date: Ymd;
}

export type ExpenseChange = NewExpense;

export class ExpenseRuleError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ExpenseRuleError';
	}
}

export const ACCOUNT_GONE = 'That account no longer exists.';
export const EXPENSE_GONE = 'That expense no longer exists.';

export interface ExpenseRow {
	id: number;
	expense_account_id: number;
	merchant: string;
	amount: number;
	category: SpendingCategory | null;
	date: Ymd;
	is_imported: number;
	reference_number: string | null;
}

export function toExpense(row: ExpenseRow): Expense {
	return {
		id: row.id,
		accountId: row.expense_account_id,
		merchant: row.merchant,
		amount: row.amount,
		category: row.category,
		date: row.date,
		isImported: row.is_imported === 1,
		referenceNumber: row.reference_number
	};
}

export async function addExpense(db: Db, e: NewExpense): Promise<number> {
	const result = await db.execute(
		`INSERT INTO expenses (expense_account_id, merchant, amount, category, date, is_imported, reference_number)
		SELECT ?, ?, ?, ?, ?, 0, NULL
		WHERE EXISTS (SELECT 1 FROM expense_accounts WHERE id = ?)`,
		[e.accountId, e.merchant, e.amount, e.category, e.date, e.accountId]
	);
	if (result.rowsAffected === 0) throw new ExpenseRuleError(ACCOUNT_GONE);
	return result.lastInsertId;
}

export async function updateExpense(db: Db, id: number, change: ExpenseChange): Promise<void> {
	const result = await db.execute(
		`UPDATE expenses SET expense_account_id = ?, merchant = ?, amount = ?, category = ?, date = ?,
			updated_at = CURRENT_TIMESTAMP
		WHERE id = ? AND EXISTS (SELECT 1 FROM expense_accounts WHERE id = ?)`,
		[change.accountId, change.merchant, change.amount, change.category, change.date, id, change.accountId]
	);
	if (result.rowsAffected > 0) return;
	const rows = await db.select<{ id: number }>('SELECT id FROM expenses WHERE id = ?', [id]);
	throw new ExpenseRuleError(rows.length === 0 ? EXPENSE_GONE : ACCOUNT_GONE);
}

export async function setExpenseCategory(db: Db, id: number, category: SpendingCategory): Promise<void> {
	const result = await db.execute('UPDATE expenses SET category = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
		category,
		id
	]);
	if (result.rowsAffected === 0) throw new ExpenseRuleError(EXPENSE_GONE);
}

export async function uncategorizedCountForMerchant(db: Db, merchant: string): Promise<number> {
	const rows = await db.select<{ n: number }>(
		'SELECT COUNT(*) AS n FROM expenses WHERE merchant = ? AND category IS NULL',
		[merchant]
	);
	return rows[0].n;
}

export async function categorizeUncategorized(db: Db, merchant: string, category: SpendingCategory): Promise<number> {
	const result = await db.execute(
		'UPDATE expenses SET category = ?, updated_at = CURRENT_TIMESTAMP WHERE merchant = ? AND category IS NULL',
		[category, merchant]
	);
	return result.rowsAffected;
}

export async function removeExpense(db: Db, id: number): Promise<void> {
	await db.execute('DELETE FROM expenses WHERE id = ?', [id]);
}

/** The category of the newest categorized expense with exactly this merchant; ties go to the higher id. */
export async function latestCategoryForMerchant(db: Db, merchant: string): Promise<SpendingCategory | null> {
	const rows = await db.select<{ category: SpendingCategory }>(
		`SELECT category FROM expenses WHERE merchant = ? AND category IS NOT NULL
		ORDER BY date DESC, id DESC LIMIT 1`,
		[merchant]
	);
	return rows.length === 0 ? null : rows[0].category;
}
