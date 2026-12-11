import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPlan, makeCurrent, type PlanDetails } from '../spending/plans';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import { addAccount } from './accounts';
import { loadNetWorthPage } from './pageData';

let db: NodeDbDriver;
let dispose: () => Promise<void>;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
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

describe('loadNetWorthPage', () => {
	it('loads accounts in display order, the profile and the current plan', async () => {
		await addAccount(db, { category: 'debt', name: 'Loan', balance: 100, minimumPayment: null, interestRate: null });
		await addAccount(db, { category: 'assets', name: 'Car', balance: 200, minimumPayment: null, interestRate: null });
		await createPlan(db, details('First'), false);
		const second = await createPlan(db, details('Second'), false);
		await makeCurrent(db, second);

		const page = await loadNetWorthPage(db);
		expect(page.accounts.map((a) => a.name)).toEqual(['Car', 'Emergency Fund', 'Loan']);
		expect(page.profile.retirementAge).toBe(65);
		expect(page.currentPlan?.name).toBe('Second');
		expect(page.currentPlan?.items).toEqual([]);
	});

	it('currentPlan is null without a current plan', async () => {
		expect((await loadNetWorthPage(db)).currentPlan).toBeNull();
	});
});
