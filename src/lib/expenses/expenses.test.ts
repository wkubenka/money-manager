import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import { addExpenseAccount } from './expenseAccounts';
import {
	ACCOUNT_GONE,
	EXPENSE_GONE,
	addExpense,
	categorizeUncategorized,
	latestCategoryForMerchant,
	removeExpense,
	setExpenseCategory,
	toExpense,
	uncategorizedCountForMerchant,
	updateExpense,
	type ExpenseRow
} from './expenses';

let db: NodeDbDriver;
let dispose: () => Promise<void>;
let acct: number;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
	acct = await addExpenseAccount(db, 'Checking');
});
afterEach(async () => {
	await dispose();
});

const rows = () => db.select<ExpenseRow>('SELECT * FROM expenses ORDER BY id');
const raw = (accountId: number, merchant: string, category: string | null, date: string) =>
	db.execute('INSERT INTO expenses (expense_account_id, merchant, amount, category, date) VALUES (?, ?, 100, ?, ?)', [
		accountId,
		merchant,
		category,
		date
	]);

describe('expenses', () => {
	it('adds an expense as hand-entered', async () => {
		const id = await addExpense(db, {
			accountId: acct,
			merchant: "Trader Joe's",
			amount: 4250,
			category: 'fixed_costs',
			date: '2026-02-10'
		});
		const [r] = await rows();
		expect(r).toMatchObject({
			id,
			expense_account_id: acct,
			merchant: "Trader Joe's",
			amount: 4250,
			category: 'fixed_costs',
			date: '2026-02-10',
			is_imported: 0,
			reference_number: null
		});
		expect(toExpense(r)).toEqual({
			id,
			accountId: acct,
			merchant: "Trader Joe's",
			amount: 4250,
			category: 'fixed_costs',
			date: '2026-02-10',
			isImported: false,
			referenceNumber: null
		});
	});

	it('accepts the ignored category', async () => {
		await addExpense(db, { accountId: acct, merchant: 'Transfer', amount: 500, category: 'ignored', date: '2026-02-10' });
		expect((await rows())[0].category).toBe('ignored');
	});

	it('adding to a missing account throws ACCOUNT_GONE and writes nothing', async () => {
		await expect(
			addExpense(db, { accountId: 999, merchant: 'X', amount: 1, category: 'savings', date: '2026-02-10' })
		).rejects.toThrow(ACCOUNT_GONE);
		expect(await rows()).toEqual([]);
	});

	it('updates every field and updated_at', async () => {
		const other = await addExpenseAccount(db, 'Visa');
		const id = await addExpense(db, { accountId: acct, merchant: 'A', amount: 100, category: 'savings', date: '2026-02-10' });
		await db.execute("UPDATE expenses SET updated_at = '2000-01-01 00:00:00'");
		await updateExpense(db, id, { accountId: other, merchant: 'B', amount: 250, category: 'guilt_free', date: '2026-03-01' });
		const [r] = await db.select<ExpenseRow & { updated_at: string }>('SELECT * FROM expenses');
		expect(r).toMatchObject({
			expense_account_id: other,
			merchant: 'B',
			amount: 250,
			category: 'guilt_free',
			date: '2026-03-01'
		});
		expect(r.updated_at).not.toBe('2000-01-01 00:00:00');
	});

	it('updating a missing expense throws EXPENSE_GONE', async () => {
		await expect(
			updateExpense(db, 999, { accountId: acct, merchant: 'B', amount: 1, category: 'savings', date: '2026-03-01' })
		).rejects.toThrow(EXPENSE_GONE);
	});

	it('updating into a missing account throws ACCOUNT_GONE and changes nothing', async () => {
		const id = await addExpense(db, { accountId: acct, merchant: 'A', amount: 100, category: 'savings', date: '2026-02-10' });
		await expect(
			updateExpense(db, id, { accountId: 999, merchant: 'B', amount: 1, category: 'savings', date: '2026-03-01' })
		).rejects.toThrow(ACCOUNT_GONE);
		expect((await rows())[0].merchant).toBe('A');
	});

	it('sets a category', async () => {
		await raw(acct, 'A', null, '2026-02-10');
		const [{ id }] = await rows();
		await setExpenseCategory(db, id, 'investments');
		expect((await rows())[0].category).toBe('investments');
		await expect(setExpenseCategory(db, 999, 'savings')).rejects.toThrow(EXPENSE_GONE);
	});

	it('counts and categorizes uncategorized expenses with the same merchant across accounts', async () => {
		const other = await addExpenseAccount(db, 'Visa');
		await raw(acct, 'Starbucks', null, '2026-02-01');
		await raw(acct, 'Starbucks', null, '2026-02-02');
		await raw(other, 'Starbucks', null, '2026-02-03');
		await raw(other, 'Starbucks', null, '2026-02-04');
		await raw(acct, 'Starbucks', 'fixed_costs', '2026-02-05');
		expect(await uncategorizedCountForMerchant(db, 'Starbucks')).toBe(4);
		expect(await categorizeUncategorized(db, 'Starbucks', 'guilt_free')).toBe(4);
		expect(await uncategorizedCountForMerchant(db, 'Starbucks')).toBe(0);
		expect((await rows()).map((r) => r.category)).toEqual([
			'guilt_free',
			'guilt_free',
			'guilt_free',
			'guilt_free',
			'fixed_costs'
		]);
	});

	it('removes an expense', async () => {
		const id = await addExpense(db, { accountId: acct, merchant: 'A', amount: 100, category: 'savings', date: '2026-02-10' });
		await removeExpense(db, id);
		expect(await rows()).toEqual([]);
	});

	it('latest category skips uncategorized expenses', async () => {
		await raw(acct, 'Netflix', 'fixed_costs', '2026-02-01');
		await raw(acct, 'Netflix', null, '2026-02-05');
		expect(await latestCategoryForMerchant(db, 'Netflix')).toBe('fixed_costs');
		expect(await latestCategoryForMerchant(db, 'Unknown')).toBeNull();
		expect(await latestCategoryForMerchant(db, 'netflix')).toBeNull();
		await raw(acct, 'Hulu', 'savings', '2026-02-01');
		await raw(acct, 'Hulu', 'guilt_free', '2026-02-01');
		expect(await latestCategoryForMerchant(db, 'Hulu')).toBe('guilt_free');
	});
});
