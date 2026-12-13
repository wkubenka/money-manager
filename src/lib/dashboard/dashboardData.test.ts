import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calculatePayoff } from '../debt/payoff';
import { addAccount } from '../netWorth/accounts';
import { addItem, createPlan, makeCurrent, type PlanDetails } from '../spending/plans';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import { loadDashboard } from './dashboardData';
import { debtFreeView } from './dashboardView';

let db: NodeDbDriver;
let dispose: () => Promise<void>;
let accountId: number;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
	const r = await db.execute("INSERT INTO expense_accounts (name) VALUES ('Checking')");
	accountId = r.lastInsertId;
});
afterEach(async () => {
	await dispose();
});

const details = (name: string): PlanDetails => ({
	name,
	monthlyIncome: 500000,
	grossMonthlyIncome: 700000,
	preTaxInvestments: 0,
	fixedCostsMiscPercent: 0
});

async function expense(merchant: string, amount: number, category: string | null, date: string) {
	const r = await db.execute(
		'INSERT INTO expenses (expense_account_id, merchant, amount, category, date) VALUES (?, ?, ?, ?, ?)',
		[accountId, merchant, amount, category, date]
	);
	return r.lastInsertId;
}

describe('loadDashboard', () => {
	it('loads accounts in id order, not display order', async () => {
		await addAccount(db, { category: 'debt', name: 'Zed', balance: 1, minimumPayment: null, interestRate: null });
		await addAccount(db, { category: 'assets', name: 'Alpha', balance: 2, minimumPayment: null, interestRate: null });
		const data = await loadDashboard(db, '2026-12-11');
		expect(data.accounts.map((a) => a.name)).toEqual(['Emergency Fund', 'Zed', 'Alpha']);
		const ids = data.accounts.map((a) => a.id);
		expect(ids).toEqual([...ids].sort((a, b) => a - b));
		expect(data.accounts[0].isEmergencyFund).toBe(true);
		expect(data.profile.emergencyFundMonths).toBe(6);
	});

	it('picks the current plan and reports whether any plan exists (tests 6, 7, 11)', async () => {
		let data = await loadDashboard(db, '2026-12-11');
		expect(data.currentPlan).toBeNull();
		expect(data.anyPlan).toBe(false);

		const first = await createPlan(db, details('Not Current Plan'), false);
		await db.execute('UPDATE spending_plans SET is_current = 0');
		data = await loadDashboard(db, '2026-12-11');
		expect(data.currentPlan).toBeNull();
		expect(data.anyPlan).toBe(true);

		await makeCurrent(db, first);
		data = await loadDashboard(db, '2026-12-11');
		expect(data.currentPlan?.name).toBe('Not Current Plan');
	});

	it('loads this month only, inclusive of the first and last day', async () => {
		await expense('a', 100, 'fixed_costs', '2026-11-30');
		await expense('b', 200, 'fixed_costs', '2026-12-01');
		await expense('c', 400, 'fixed_costs', '2026-12-31');
		await expense('d', 800, 'fixed_costs', '2027-01-01');
		await expense('e', 1600, 'guilt_free', '2026-12-15');
		await expense('f', 3200, 'ignored', '2026-12-15');
		await expense('g', 6400, null, '2026-12-15');
		const data = await loadDashboard(db, '2026-12-11');
		expect(data.monthTotals).toEqual({ fixed_costs: 600, guilt_free: 1600, ignored: 3200 });
	});

	it('counts uncategorized expenses across all time', async () => {
		await expense('a', 1, null, '2020-01-01');
		await expense('b', 1, null, '2026-12-11');
		await expense('c', 1, 'savings', '2026-12-11');
		expect((await loadDashboard(db, '2026-12-11')).uncategorizedCount).toBe(2);
	});

	it('lists the six newest expenses, date then id descending, all categories', async () => {
		const ids: number[] = [];
		ids.push(await expense('old', 1, 'savings', '2026-01-01'));
		ids.push(await expense('m1', 2, null, '2026-12-03'));
		ids.push(await expense('m2', 3, 'ignored', '2026-12-03'));
		ids.push(await expense('m3', 4, 'fixed_costs', '2026-12-05'));
		ids.push(await expense('m4', 5, null, '2026-11-20'));
		ids.push(await expense('m5', 6, null, '2026-11-21'));
		ids.push(await expense('m6', 7, null, '2026-11-22'));
		const data = await loadDashboard(db, '2026-12-11');
		expect(data.recentExpenses.map((e) => e.merchant)).toEqual(['m3', 'm2', 'm1', 'm6', 'm5', 'm4']);
		expect(data.recentExpenses[0]).toEqual({
			id: ids[3],
			merchant: 'm3',
			amount: 4,
			category: 'fixed_costs',
			date: '2026-12-05'
		});
		expect(data.recentExpenses[1].category).toBe('ignored');
		expect(data.recentExpenses[2].category).toBeNull();
	});

	it('is empty and zero for a new file', async () => {
		const data = await loadDashboard(db, '2026-12-11');
		expect(data.recentExpenses).toEqual([]);
		expect(data.monthTotals).toEqual({});
		expect(data.uncategorizedCount).toBe(0);
	});

	it('rounds a three-decimal APR to two decimals, and the Debt Free card follows (old decimal:2 cast)', async () => {
		const a = await addAccount(db, {
			category: 'debt', name: 'A', balance: 951000, minimumPayment: 2500, interestRate: 5
		});
		await addAccount(db, { category: 'debt', name: 'B', balance: 250000, minimumPayment: 2500, interestRate: 5.56 });
		await db.execute('UPDATE net_worth_accounts SET interest_rate = 5.555 WHERE id = ?', [a]);
		const planId = await createPlan(db, details('P'), false);
		await makeCurrent(db, planId);
		await addItem(db, planId, 'fixed_costs', 'Debt Payments', 7500);

		const data = await loadDashboard(db, '2026-12-11');
		expect(data.accounts.find((x) => x.id === a)?.interestRate).toBe(5.56);

		const expected = calculatePayoff(
			[
				{ balance: 951000, interestRate: 5.56, minimumPayment: 2500 },
				{ balance: 250000, interestRate: 5.56, minimumPayment: 2500 }
			],
			7500
		);
		expect(expected?.monthsToPayoff).toBe(295);
		const view = debtFreeView(data.accounts, data.currentPlan, '2026-12-11');
		const reference = debtFreeView(
			data.accounts.map((x) => ({ ...x, interestRate: 5.56 })),
			data.currentPlan,
			'2026-12-11'
		);
		expect(view).toEqual(reference);
		expect(view).toMatchObject({ kind: 'payoff' });
	});
});
