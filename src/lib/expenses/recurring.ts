import type { Db, Statement } from '../db/types';
import type { Ymd } from '../format/dates';
import type { SpendingCategory } from '../spending/category';
import { ACCOUNT_GONE, ExpenseRuleError } from './expenses';
import { dueDate, dueMonths, firstDueMonth, nextMonth, type Ym } from './recurringSchedule';

export interface RecurringDetails {
	merchant: string;
	category: SpendingCategory;
	amount: number;
	/** Day of the month, 1 to 31; a shorter month uses its last day. */
	day: number;
}

export interface RecurringExpense extends RecurringDetails {
	id: number;
	accountId: number;
}

export const RECURRING_GONE = 'That recurring expense no longer exists.';

export function listRecurring(db: Db, accountId: number): Promise<RecurringExpense[]> {
	return db.select<RecurringExpense>(
		`SELECT id, expense_account_id AS accountId, merchant, category, amount, day_of_month AS day
		FROM recurring_expenses WHERE expense_account_id = ? ORDER BY day_of_month, merchant, id`,
		[accountId]
	);
}

/**
 * Adds every recurring expense due by `today` and returns how many it added. Each expense and its item's months are
 * written together, and only while the item is still at the month that was read, so overlapping runs add it once.
 */
export async function addDue(db: Db, today: Ymd): Promise<number> {
	// The join leaves out an item whose account is gone (deleted by a program without foreign keys on).
	const items = await db.select<{ id: number; day: number; nextDue: Ym }>(
		`SELECT r.id, r.day_of_month AS day, r.next_due_month AS nextDue
		FROM recurring_expenses r JOIN expense_accounts a ON a.id = r.expense_account_id ORDER BY r.id`
	);
	const inserts: Statement[] = [];
	const moves: Statement[] = [];
	for (const { id, day, nextDue } of items) {
		for (const month of dueMonths(nextDue, day, today)) {
			inserts.push({
				sql: `INSERT INTO expenses (expense_account_id, merchant, amount, category, date, is_imported, reference_number)
					SELECT expense_account_id, merchant, amount, category, ?, 0, NULL
					FROM recurring_expenses WHERE id = ? AND next_due_month = ? AND day_of_month = ?`,
				params: [dueDate(month, day), id, month, day]
			});
			moves.push({
				sql: `UPDATE recurring_expenses SET last_added_month = ?, next_due_month = ?, updated_at = CURRENT_TIMESTAMP
					WHERE id = ? AND next_due_month = ? AND day_of_month = ?`,
				params: [month, nextMonth(month), id, month, day]
			});
		}
	}
	if (inserts.length === 0) return 0;
	const results = await db.transaction(inserts.flatMap((insert, i) => [insert, moves[i]]));
	return results.reduce((added, result, i) => added + (i % 2 === 0 ? result.rowsAffected : 0), 0);
}

/**
 * Starts at the next time its day comes, today included. One due today is added with it, in the same transaction: a
 * failure saves neither, so trying again can't leave two items.
 */
export async function addRecurring(db: Db, accountId: number, d: RecurringDetails, today: Ymd): Promise<number> {
	const first = firstDueMonth(d.day, today, null);
	const dueToday = dueDate(first, d.day) === today;
	const statements: Statement[] = [
		{
			sql: `INSERT INTO recurring_expenses
				(expense_account_id, merchant, amount, category, day_of_month, next_due_month, last_added_month)
				SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM expense_accounts WHERE id = ?)`,
			params: [
				accountId,
				d.merchant,
				d.amount,
				d.category,
				d.day,
				dueToday ? nextMonth(first) : first,
				dueToday ? first : null,
				accountId
			]
		}
	];
	if (dueToday) {
		statements.push({
			sql: `INSERT INTO expenses (expense_account_id, merchant, amount, category, date, is_imported, reference_number)
				SELECT ?, ?, ?, ?, ?, 0, NULL WHERE EXISTS (SELECT 1 FROM expense_accounts WHERE id = ?)`,
			params: [accountId, d.merchant, d.amount, d.category, today, accountId]
		});
	}
	const [item] = await db.transaction(statements);
	if (item.rowsAffected === 0) throw new ExpenseRuleError(ACCOUNT_GONE);
	return item.lastInsertId;
}

/** Changes future months only. A new day restarts the schedule; what was already due is added first, as it was. */
export async function updateRecurring(db: Db, id: number, d: RecurringDetails, today: Ymd): Promise<void> {
	await addDue(db, today);
	const [item] = await db.select<{ day: number; nextDue: Ym; lastAdded: Ym | null }>(
		`SELECT day_of_month AS day, next_due_month AS nextDue, last_added_month AS lastAdded
		FROM recurring_expenses WHERE id = ?`,
		[id]
	);
	if (!item) throw new ExpenseRuleError(RECURRING_GONE);
	const nextDue = d.day === item.day ? item.nextDue : firstDueMonth(d.day, today, item.lastAdded);
	await db.execute(
		`UPDATE recurring_expenses SET merchant = ?, amount = ?, category = ?, day_of_month = ?, next_due_month = ?,
			updated_at = CURRENT_TIMESTAMP
		WHERE id = ?`,
		[d.merchant, d.amount, d.category, d.day, nextDue, id]
	);
	await addDue(db, today);
}

/** The expenses it already added stay. */
export async function removeRecurring(db: Db, id: number): Promise<void> {
	await db.execute('DELETE FROM recurring_expenses WHERE id = ?', [id]);
}
