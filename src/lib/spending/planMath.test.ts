import { describe, expect, it } from 'vitest';
import golden from './fixtures/spending-plans.golden.json';
import { formatPercent } from '$lib/format/money';
import { SPENDING_CASES } from './category';
import {
	categoryPercent,
	categoryTotal,
	fixedCostsMiscellaneous,
	plannedTotal,
	summarize
} from './planMath';

const fc = (amount: number) => ({ category: 'fixed_costs', amount });

describe('plan math', () => {
	it('category total adds the misc buffer to fixed costs', () => {
		expect(
			categoryTotal({ monthlyIncome: 500000, fixedCostsMiscPercent: 15, items: [fc(100000), fc(50000)] }, 'fixed_costs')
		).toBe(172500);
	});
	it('category percent is of take-home income, one decimal', () => {
		expect(
			categoryPercent({ monthlyIncome: 500000, fixedCostsMiscPercent: 15, items: [fc(250000)] }, 'fixed_costs')
		).toBe(57.5);
	});
	it('every percent is zero when income is zero, and guilt-free total goes negative', () => {
		const p = { monthlyIncome: 0, fixedCostsMiscPercent: 15, items: [fc(100000)] };
		for (const c of SPENDING_CASES) expect(categoryPercent(p, c) + 0).toBe(0);
		expect(categoryTotal(p, 'guilt_free')).toBe(-115000);
	});
	it('guilt-free is what is left', () => {
		const p = {
			monthlyIncome: 500000,
			fixedCostsMiscPercent: 15,
			items: [fc(250000), { category: 'investments', amount: 50000 }, { category: 'savings', amount: 50000 }]
		};
		expect(categoryTotal(p, 'guilt_free')).toBe(112500);
		expect(categoryPercent(p, 'guilt_free')).toBe(22.5);
	});
	it('planned total counts every item plus the buffer', () => {
		expect(plannedTotal({ monthlyIncome: 500000, fixedCostsMiscPercent: 15, items: [fc(300000)] })).toBe(345000);
		expect(
			plannedTotal({
				monthlyIncome: 500000,
				fixedCostsMiscPercent: 0,
				items: [fc(1), { category: 'guilt_free', amount: 2 }, { category: 'ignored', amount: 4 }]
			})
		).toBe(7);
	});
	it('zero misc percent adds no buffer', () => {
		const p = { monthlyIncome: 500000, fixedCostsMiscPercent: 0, items: [fc(200000)] };
		expect(fixedCostsMiscellaneous(p)).toBe(0);
		expect(categoryTotal(p, 'fixed_costs')).toBe(200000);
		expect(categoryTotal(p, 'guilt_free')).toBe(300000);
	});
	it('matches PHP on every golden plan', () => {
		for (const g of golden.plans) {
			const p = {
				monthlyIncome: g.plan.monthly_income,
				fixedCostsMiscPercent: g.plan.fixed_costs_misc_percent,
				items: g.plan.items
			};
			expect(fixedCostsMiscellaneous(p), g.name).toBe(g.out.misc);
			expect(plannedTotal(p), g.name).toBe(g.out.planned);
			for (const s of summarize(p)) {
				expect(s.total, `${g.name} ${s.category}`).toBe(g.out.totals[s.category]);
				expect(s.percent + 0, `${g.name} ${s.category}`).toBe(g.out.percents[s.category] + 0);
				expect(formatPercent(s.percent)).toBe(
					g.out.percentText[s.category] === '-0' ? '0' : g.out.percentText[s.category]
				);
				expect(s.healthy, `${g.name} ${s.category}`).toBe(g.out.healthy[s.category]);
			}
		}
	});
});
