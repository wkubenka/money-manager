import { describe, expect, it } from 'vitest';
import golden from './fixtures/spending-plans.golden.json';
import { isWithinIdeal, SPENDING_CASES, type SpendingCategory } from './category';

describe('spending categories', () => {
	it('is within ideal when in range', () => {
		expect(isWithinIdeal('fixed_costs', 55)).toBe(true);
		expect(isWithinIdeal('investments', 10)).toBe(true);
		expect(isWithinIdeal('savings', 7.5)).toBe(true);
		expect(isWithinIdeal('guilt_free', 25)).toBe(true);
	});
	it('fixed costs below the range is still fine', () => {
		expect(isWithinIdeal('fixed_costs', 40)).toBe(true);
		expect(isWithinIdeal('fixed_costs', 65)).toBe(false);
	});
	it('is not within ideal outside the range', () => {
		expect(isWithinIdeal('investments', 5)).toBe(false);
		expect(isWithinIdeal('savings', 15)).toBe(false);
		expect(isWithinIdeal('guilt_free', 40)).toBe(false);
	});
	it('ignored is never within ideal', () => {
		expect(isWithinIdeal('ignored', 0)).toBe(false);
		expect(isWithinIdeal('ignored', 50)).toBe(false);
	});
	it('investments and savings over the range are fine when guilt-free is healthy', () => {
		expect(isWithinIdeal('investments', 15)).toBe(false);
		expect(isWithinIdeal('savings', 15)).toBe(false);
		expect(isWithinIdeal('investments', 15, true)).toBe(true);
		expect(isWithinIdeal('savings', 15, true)).toBe(true);
		expect(isWithinIdeal('investments', 5, true)).toBe(false);
		expect(isWithinIdeal('savings', 3, true)).toBe(false);
	});
	it('spending cases leave out ignored', () => {
		expect(SPENDING_CASES).toEqual(['fixed_costs', 'investments', 'savings', 'guilt_free']);
	});
	it('matches PHP on every golden ideal case', () => {
		for (const c of golden.ideal)
			expect(isWithinIdeal(c.category as SpendingCategory, c.percent, c.gfHealthy)).toBe(c.out);
	});
});
