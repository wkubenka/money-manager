import { describe, expect, it } from 'vitest';
import golden from '$lib/testing/fixtures/net-worth-dashboard.golden.json';
import type { Plan } from '$lib/spending/plans';
import type { Profile } from './profile';
import {
	assumedRate,
	dashboardProjection,
	netWorthProjection,
	percentLabel,
	projectRetirement,
	safeMonthlyCents
} from './retirement';

describe('retirement projection', () => {
	it('projection matches PHP', () => {
		for (const c of golden.projection) {
			const projected = projectRetirement({
				investedCents: c.in.invested,
				monthlyContributionCents: c.in.contribution,
				months: c.in.months,
				expectedReturn: c.in.expectedReturn
			});
			expect(projected, JSON.stringify(c.in)).toBe(c.out.projected);
			expect(safeMonthlyCents(projected, c.in.withdrawalRate), JSON.stringify(c.in)).toBe(
				c.out.safeNetWorth
			);
		}
	});

	const profile = (o: Partial<Profile> = {}): Profile => ({
		dateOfBirth: '1996-12-11',
		retirementAge: 65,
		expectedReturn: 7,
		withdrawalRate: 4,
		emergencyFundMonths: 6,
		...o
	});
	const plan = {
		id: 1,
		name: 'P',
		monthlyIncome: 500000,
		grossMonthlyIncome: 0,
		preTaxInvestments: 50000,
		fixedCostsMiscPercent: 15,
		isCurrent: true,
		items: [{ id: 1, category: 'investments', name: 'Stocks', amount: 50000, sortOrder: 0 }]
	} as Plan;

	it('an absurd imported retirement age projects $0, never Infinity', () => {
		const absurd = profile({ retirementAge: 5000, expectedReturn: 30 }); // the pot overflows to Infinity
		expect(netWorthProjection(absurd, 5000000, plan, '2026-12-11')).toMatchObject({
			projectedCents: 0,
			safeMonthlyCents: 0
		});
		expect(dashboardProjection(absurd, 5000000, plan, '2026-12-11')).toMatchObject({ projectedCents: 0 });
	});

	it('shows the reference projection on both pages', () => {
		expect(netWorthProjection(profile(), 5000000, plan, '2026-12-11')).toEqual({
			currentAge: 30,
			yearsToRetirement: 35,
			investedToday: 5000000,
			monthlyContribution: 100000,
			projectedCents: 224524270,
			safeMonthlyCents: 748414
		});
		expect(dashboardProjection(profile(), 5000000, plan, '2026-12-11')).toEqual({
			projectedCents: 224524270,
			monthlyWithdrawal: 748414,
			retirementAge: 65
		});
	});

	it('pre-tax investments count toward the contribution', () => {
		const p = { ...plan, preTaxInvestments: 100000 };
		expect(
			dashboardProjection(profile({ expectedReturn: 0 }), 0, p, '2026-12-11')!.projectedCents
		).toBe(63000000);
	});

	it('the two pages guard differently', () => {
		const baby = profile({ dateOfBirth: '2026-06-01' });
		expect(netWorthProjection(baby, 0, null, '2026-12-11')?.currentAge).toBe(0);
		expect(dashboardProjection(baby, 0, null, '2026-12-11')).toBeNull();
		expect(
			netWorthProjection(profile({ withdrawalRate: 0 }), 5000000, plan, '2026-12-11')!
				.safeMonthlyCents
		).toBe(0);
		expect(
			dashboardProjection(profile({ withdrawalRate: 0 }), 5000000, plan, '2026-12-11')!
				.monthlyWithdrawal
		).toBeNull();
		expect(dashboardProjection(profile(), 0, null, '2026-12-11')!.monthlyWithdrawal).toBeNull();
	});

	it('no projection without a birthday or at retirement age', () => {
		expect(netWorthProjection(profile({ dateOfBirth: null }), 0, null, '2026-12-11')).toBeNull();
		expect(netWorthProjection(profile({ retirementAge: 30 }), 0, null, '2026-12-11')).toBeNull();
		expect(dashboardProjection(profile({ retirementAge: null }), 0, null, '2026-12-11')).toBeNull();
	});

	it('imported profile oddities', () => {
		expect(assumedRate(null)).toBe(0);
		expect(assumedRate(7.25)).toBe(7.3);
		expect(
			netWorthProjection(profile({ dateOfBirth: '2030-01-01' }), 0, null, '2026-12-11')?.currentAge
		).toBe(-3);
		const soon = profile({ dateOfBirth: '2027-01-01' });
		expect(netWorthProjection(soon, 0, null, '2026-12-11')?.currentAge).toBe(0);
		expect(dashboardProjection(soon, 0, null, '2026-12-11')).toBeNull();
		expect(percentLabel(7)).toBe('7');
		expect(percentLabel(7.5)).toBe('7.5');
		expect(percentLabel(10)).toBe('10');
		expect(percentLabel(0)).toBe('0');
	});
});
