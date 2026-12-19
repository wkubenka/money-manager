import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import { addExpense, ACCOUNT_GONE, ExpenseRuleError } from './expenses';
import { addExpenseAccount, listExpenseAccounts, removeExpenseAccount, renameExpenseAccount } from './expenseAccounts';

let db: NodeDbDriver;
let dispose: () => Promise<void>;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
});
afterEach(async () => {
	await dispose();
});

describe('expense accounts', () => {
	it('lists accounts by name then id', async () => {
		const b = await addExpenseAccount(db, 'Visa');
		const a = await addExpenseAccount(db, 'Checking');
		const c = await addExpenseAccount(db, 'Visa');
		expect(await listExpenseAccounts(db)).toEqual([
			{ id: a, name: 'Checking' },
			{ id: b, name: 'Visa' },
			{ id: c, name: 'Visa' }
		]);
	});

	it('adds, renames and removes an account', async () => {
		const id = await addExpenseAccount(db, 'Checking');
		expect(id).toBeGreaterThan(0);
		await renameExpenseAccount(db, id, 'Savings');
		expect(await listExpenseAccounts(db)).toEqual([{ id, name: 'Savings' }]);
		await removeExpenseAccount(db, id);
		expect(await listExpenseAccounts(db)).toEqual([]);
	});

	it('rename of a missing account throws ACCOUNT_GONE', async () => {
		await expect(renameExpenseAccount(db, 999, 'X')).rejects.toThrow(ACCOUNT_GONE);
		await expect(renameExpenseAccount(db, 999, 'X')).rejects.toBeInstanceOf(ExpenseRuleError);
	});

	it('removing an account removes its expenses', async () => {
		const id = await addExpenseAccount(db, 'Checking');
		for (const m of ['A', 'B', 'C'])
			await addExpense(db, { accountId: id, merchant: m, amount: 100, category: 'guilt_free', date: '2026-02-10' });
		expect((await db.select('SELECT id FROM expenses')).length).toBe(3);
		await removeExpenseAccount(db, id);
		expect(await db.select('SELECT id FROM expenses')).toEqual([]);
	});
});
