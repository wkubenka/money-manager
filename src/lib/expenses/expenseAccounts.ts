import type { Db } from '../db/types';
import { ACCOUNT_GONE, ExpenseRuleError } from './expenses';

export interface ExpenseAccount {
	id: number;
	name: string;
}

export function listExpenseAccounts(db: Db): Promise<ExpenseAccount[]> {
	return db.select<ExpenseAccount>('SELECT id, name FROM expense_accounts ORDER BY name, id');
}

export async function addExpenseAccount(db: Db, name: string): Promise<number> {
	const result = await db.execute('INSERT INTO expense_accounts (name) VALUES (?)', [name]);
	return result.lastInsertId;
}

export async function renameExpenseAccount(db: Db, id: number, name: string): Promise<void> {
	const result = await db.execute('UPDATE expense_accounts SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
		name,
		id
	]);
	if (result.rowsAffected === 0) throw new ExpenseRuleError(ACCOUNT_GONE);
}

/** Its expenses go with it (ON DELETE CASCADE). */
export async function removeExpenseAccount(db: Db, id: number): Promise<void> {
	await db.execute('DELETE FROM expense_accounts WHERE id = ?', [id]);
}
