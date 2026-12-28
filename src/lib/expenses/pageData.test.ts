import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import { addExpenseAccount } from './expenseAccounts';
import { addExpense } from './expenses';
import { loadExpensesPage } from './pageData';
import { addRecurring } from './recurring';

let db: NodeDbDriver;
let dispose: () => Promise<void>;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
});
afterEach(async () => {
	await dispose();
});

describe('loadExpensesPage', () => {
	it("loads the tab's list, totals, accounts and count", async () => {
		const a = await addExpenseAccount(db, 'Checking');
		const b = await addExpenseAccount(db, 'Card');
		await addExpense(db, { accountId: a, merchant: 'Shop', amount: 1000, category: 'guilt_free', date: '2026-12-03' });
		await addExpense(db, { accountId: b, merchant: 'Rent', amount: 5000, category: 'fixed_costs', date: '2026-12-02' });
		await db.execute(
			"INSERT INTO expenses (expense_account_id, merchant, amount, category, date) VALUES (?, 'Mystery', 700, NULL, '2026-12-04')",
			[a]
		);

		const page = await loadExpensesPage(db, { kind: 'account', id: a }, 25, '2026-12-14');
		expect(page.accounts.map((x) => x.name)).toEqual(['Card', 'Checking']);
		expect(page.tab).toEqual({ kind: 'account', id: a });
		expect(page.expenses.map((e) => e.merchant)).toEqual(['Mystery', 'Shop']);
		expect(page.hasMore).toBe(false);
		expect(page.uncategorizedCount).toBe(1);
		expect(page.totals.categoryTotals.guilt_free).toBe(1000);
		expect(page.totals.categoryTotals.fixed_costs).toBe(0);
	});

	it('falls back to All when the account is gone', async () => {
		const a = await addExpenseAccount(db, 'Checking');
		await addExpense(db, { accountId: a, merchant: 'Shop', amount: 1000, category: 'guilt_free', date: '2026-12-03' });
		const page = await loadExpensesPage(db, { kind: 'account', id: 999 }, 25, '2026-12-14');
		expect(page.tab).toEqual({ kind: 'all' });
		expect(page.expenses).toHaveLength(1);
	});

	it("loads the shown account's recurring expenses, and none on other tabs", async () => {
		const a = await addExpenseAccount(db, 'Checking');
		const b = await addExpenseAccount(db, 'Card');
		const rent = { merchant: 'Rent', category: 'fixed_costs', amount: 220000, day: 1 } as const;
		await addRecurring(db, a, rent, '2026-12-14');
		await addRecurring(db, b, { ...rent, merchant: 'Gym' }, '2026-12-14');
		const page = await loadExpensesPage(db, { kind: 'account', id: a }, 25, '2026-12-14');
		expect(page.recurring.map((r) => r.merchant)).toEqual(['Rent']);
		expect((await loadExpensesPage(db, { kind: 'all' }, 25, '2026-12-14')).recurring).toEqual([]);
	});
});
