import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import { addExpenseAccount } from './expenseAccounts';
import { PAGE_SIZE, expenseTotals, listExpenses, uncategorizedCount, type ExpenseTab } from './expenseList';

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

const raw = (accountId: number, category: string | null, date: string, amount = 100, merchant = 'Shop') =>
	db.execute('INSERT INTO expenses (expense_account_id, merchant, amount, category, date) VALUES (?, ?, ?, ?, ?)', [
		accountId,
		merchant,
		amount,
		category,
		date
	]);
const all: ExpenseTab = { kind: 'all' };
const TODAY = '2026-03-15';

describe('listExpenses', () => {
	it('lists newest first, 25 at a time', async () => {
		expect(PAGE_SIZE).toBe(25);
		for (let i = 1; i <= 30; i++) await raw(acct, 'fixed_costs', `2026-02-${String(i % 28 + 1).padStart(2, '0')}`);
		const page = await listExpenses(db, all, 25);
		expect(page.expenses).toHaveLength(25);
		expect(page.hasMore).toBe(true);
		const dates = page.expenses.map((e) => e.date);
		expect(dates).toEqual([...dates].sort().reverse());
		const full = await listExpenses(db, all, 50);
		expect(full.expenses).toHaveLength(30);
		expect(full.hasMore).toBe(false);
	});

	it('filters by tab', async () => {
		const other = await addExpenseAccount(db, 'Card');
		await raw(acct, 'fixed_costs', '2026-03-01', 100, 'A');
		await raw(other, null, '2026-03-02', 100, 'B');
		await raw(other, 'ignored', '2026-03-03', 100, 'C');
		const merchants = async (tab: ExpenseTab) =>
			(await listExpenses(db, tab, 25)).expenses.map((e) => e.merchant).sort();
		expect(await merchants(all)).toEqual(['A', 'B', 'C']);
		expect(await merchants({ kind: 'account', id: acct })).toEqual(['A']);
		expect(await merchants({ kind: 'account', id: other })).toEqual(['B', 'C']);
		expect(await merchants({ kind: 'uncategorized' })).toEqual(['B']);
		expect(await merchants({ kind: 'category', category: 'ignored' })).toEqual(['C']);
		expect(await merchants({ kind: 'category', category: 'fixed_costs' })).toEqual(['A']);
	});
});

describe('uncategorizedCount', () => {
	it('ignores ignored', async () => {
		const other = await addExpenseAccount(db, 'Card');
		await raw(acct, null, '2026-03-01');
		await raw(other, null, '2026-03-02');
		await raw(acct, 'ignored', '2026-03-03');
		await raw(acct, 'savings', '2026-03-04');
		expect(await uncategorizedCount(db)).toBe(2);
	});
});

describe('expenseTotals', () => {
	it('month total excludes ignored and uncategorized', async () => {
		await raw(acct, 'fixed_costs', '2026-03-05', 5000);
		await raw(acct, 'ignored', '2026-03-06', 3000);
		await raw(acct, null, '2026-03-07', 700);
		expect((await expenseTotals(db, all, TODAY)).monthTotal).toBe(5000);
		expect((await expenseTotals(db, { kind: 'uncategorized' }, TODAY)).monthTotal).toBe(0);
	});

	it('category totals for this month', async () => {
		await raw(acct, 'fixed_costs', '2026-03-05', 5000);
		await raw(acct, 'fixed_costs', '2026-03-06', 250);
		await raw(acct, 'guilt_free', '2026-03-07', 700);
		await raw(acct, 'savings', '2026-02-07', 900);
		const t = await expenseTotals(db, all, TODAY);
		expect(t.categoryTotals).toEqual({ fixed_costs: 5250, investments: 0, savings: 0, guilt_free: 700 });
	});

	it('history of earlier months', async () => {
		await raw(acct, 'fixed_costs', '2026-02-06', 5000);
		await raw(acct, 'guilt_free', '2026-02-11', 3000);
		await raw(acct, 'ignored', '2026-02-12', 900);
		await raw(acct, 'fixed_costs', '2026-03-02', 111);
		expect((await expenseTotals(db, all, TODAY)).history).toEqual([
			{ month: '2026-02', label: 'February 2026', total: 8000, categories: { fixed_costs: 5000, guilt_free: 3000 } }
		]);
	});

	it('history respects the account tab and lists newest month first', async () => {
		const other = await addExpenseAccount(db, 'Card');
		await raw(acct, 'savings', '2026-01-06', 100);
		await raw(acct, 'savings', '2026-02-06', 200);
		await raw(other, 'savings', '2026-02-07', 400);
		const h = (await expenseTotals(db, { kind: 'account', id: acct }, TODAY)).history;
		expect(h.map((m) => [m.month, m.total])).toEqual([
			['2026-02', 200],
			['2026-01', 100]
		]);
	});

	it('history keeps the full total when a case is negative or no case is positive', async () => {
		await raw(acct, 'fixed_costs', '2026-02-06', 5000);
		await raw(acct, 'savings', '2026-02-07', -200);
		await raw(acct, 'guilt_free', '2026-01-06', -300);
		await raw(acct, 'fixed_costs', '2026-01-07', 0);
		expect((await expenseTotals(db, all, TODAY)).history).toEqual([
			{ month: '2026-02', label: 'February 2026', total: 4800, categories: { fixed_costs: 5000 } },
			{ month: '2026-01', label: 'January 2026', total: -300, categories: {} }
		]);
	});

	it('month edges', async () => {
		await raw(acct, 'fixed_costs', '2026-03-01', 100);
		await raw(acct, 'fixed_costs', '2026-03-31', 200);
		await raw(acct, 'fixed_costs', '2026-02-28', 400);
		const t = await expenseTotals(db, all, TODAY);
		expect(t.monthTotal).toBe(300);
		expect(t.history.map((m) => [m.month, m.total])).toEqual([['2026-02', 400]]);
	});

	it('orders and labels months across a year boundary', async () => {
		await raw(acct, 'fixed_costs', '2026-11-05', 100);
		await raw(acct, 'fixed_costs', '2026-12-05', 200);
		const h = (await expenseTotals(db, all, '2027-01-10')).history;
		expect(h.map((m) => m.label)).toEqual(['December 2026', 'November 2026']);
	});
});
