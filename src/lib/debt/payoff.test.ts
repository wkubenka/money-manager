import { describe, expect, it } from 'vitest';
import golden from '$lib/testing/fixtures/net-worth-dashboard.golden.json';
import { calculatePayoff, MAX_MONTHS, type PayoffDebt } from './payoff';

const debt = (
	name: string | undefined,
	balance: number,
	interestRate: number,
	minimumPayment: number
): PayoffDebt => ({ name, balance, interestRate, minimumPayment });

describe('calculatePayoff', () => {
	it('calculates payoff date for a single debt', () => {
		const r = calculatePayoff([debt(undefined, 1_000_000, 20, 50_000)], 50_000);
		expect(r).not.toBeNull();
		expect(r!.monthsToPayoff).toBeGreaterThan(0);
		expect(r!.monthsToPayoff).toBeLessThan(30);
		expect(r!.totalInterestPaid).toBeGreaterThan(0);
	});

	it('avalanche method pays highest rate first', () => {
		const r = calculatePayoff(
			[debt(undefined, 500_000, 25, 10_000), debt(undefined, 500_000, 5, 10_000)],
			60_000
		);
		expect(r).not.toBeNull();
		expect(r!.monthsToPayoff).toBeGreaterThan(0);
		expect(r!.monthsToPayoff).toBeLessThan(24);
	});

	it('freed minimum payment rolls into next debt', () => {
		const debts = [debt(undefined, 1_000_000, 15, 20_000), debt(undefined, 100_000, 10, 20_000)];
		const withExtra = calculatePayoff(debts, 50_000);
		const minimumsOnly = calculatePayoff(debts, 40_000);
		expect(withExtra!.monthsToPayoff).toBeLessThan(minimumsOnly!.monthsToPayoff);
	});

	it('returns null when no debts exist', () => {
		expect(calculatePayoff([], 50_000)).toBeNull();
	});

	it('returns null when monthly payment is zero', () => {
		expect(calculatePayoff([debt(undefined, 500_000, 10, 10_000)], 0)).toBeNull();
	});

	it('handles zero interest rate debt', () => {
		const r = calculatePayoff([debt(undefined, 500_000, 0, 20_000)], 20_000);
		expect(r!.monthsToPayoff).toBe(25);
		expect(r!.totalInterestPaid).toBe(0);
	});

	it('snowball method pays smallest balance first', () => {
		const debts = [debt('Big Loan', 800_000, 25, 10_000), debt('Small Loan', 200_000, 5, 10_000)];
		const snowball = calculatePayoff(debts, 60_000, 'snowball');
		const avalanche = calculatePayoff(debts, 60_000, 'avalanche');
		expect(snowball!.totalInterestPaid).toBeGreaterThan(avalanche!.totalInterestPaid);
	});

	it('caps at maximum months to prevent infinite loop', () => {
		const r = calculatePayoff([debt(undefined, 100_000_000, 25, 100)], 100);
		expect(r!.monthsToPayoff).toBe(MAX_MONTHS);
		expect(MAX_MONTHS).toBe(360);
	});

	it('returns monthly timeline data', () => {
		const r = calculatePayoff([debt('Credit Card', 500_000, 20, 20_000)], 20_000);
		expect(r!.timeline.length).toBeGreaterThan(0);
		const first = r!.timeline[0];
		expect(first.month).toBe(1);
		expect(first.balances.has('Credit Card')).toBe(true);
		expect(first.balances.get('Credit Card')!).toBeLessThan(500_000);
		expect(first.interest).toBeGreaterThan(0);
	});

	it('returns payoff order tracking', () => {
		const r = calculatePayoff(
			[debt('Small Debt', 100_000, 10, 10_000), debt('Big Debt', 500_000, 15, 10_000)],
			50_000
		);
		expect(r!.payoffOrder).toHaveLength(2);
		expect(r!.payoffOrder[0]).toHaveProperty('name');
		expect(r!.payoffOrder[0].paidOffMonth).toBeGreaterThan(0);
		expect(r!.payoffOrder[0].paidOffMonth).toBeLessThan(r!.payoffOrder[1].paidOffMonth);
	});

	it('timeline balances reach zero at payoff', () => {
		const r = calculatePayoff([debt('Loan', 500_000, 10, 20_000)], 20_000);
		expect(r!.timeline[r!.timeline.length - 1].balances.get('Loan')).toBe(0);
	});

	it('lump sum payment reduces payoff time', () => {
		const debts = [debt('Car Loan', 1_000_000, 10, 20_000)];
		const withLump = calculatePayoff(debts, 30_000, 'avalanche', 500_000, 1);
		const without = calculatePayoff(debts, 30_000);
		expect(withLump!.monthsToPayoff).toBeLessThan(without!.monthsToPayoff);
		expect(withLump!.totalInterestPaid).toBeLessThan(without!.totalInterestPaid);
	});

	it('lump sum applied in correct month', () => {
		const r = calculatePayoff([debt('Loan', 1_000_000, 10, 20_000)], 20_000, 'avalanche', 500_000, 3);
		const drop = r!.timeline[1].balances.get('Loan')! - r!.timeline[2].balances.get('Loan')!;
		expect(drop).toBeGreaterThan(400_000);
	});

	it('handles debt with zero minimum payment', () => {
		const r = calculatePayoff([debt('Interest-Free Loan', 500_000, 0, 0)], 25_000);
		expect(r!.monthsToPayoff).toBe(20);
		expect(r!.totalInterestPaid).toBe(0);
	});

	it('handles debt with zero interest rate and zero minimum payment', () => {
		const r = calculatePayoff([debt('Family Loan', 100_000, 0, 0)], 50_000);
		expect(r!.monthsToPayoff).toBe(2);
		expect(r!.totalInterestPaid).toBe(0);
	});

	it('snowball payoff order targets smallest balance first', () => {
		const r = calculatePayoff(
			[
				debt('Large', 1_000_000, 25, 10_000),
				debt('Small', 100_000, 5, 5_000),
				debt('Medium', 300_000, 15, 10_000)
			],
			80_000,
			'snowball'
		);
		expect(r!.payoffOrder.map((p) => p.name)).toEqual(['Small', 'Medium', 'Large']);
	});

	it('lump sum works with snowball strategy', () => {
		const debts = [debt('Big Debt', 800_000, 20, 10_000), debt('Small Debt', 200_000, 5, 10_000)];
		const withLump = calculatePayoff(debts, 50_000, 'snowball', 300_000, 1);
		const without = calculatePayoff(debts, 50_000, 'snowball');
		expect(withLump!.monthsToPayoff).toBeLessThan(without!.monthsToPayoff);
		expect(withLump!.totalInterestPaid).toBeLessThan(without!.totalInterestPaid);
	});

	it('returns null when monthly payment is negative', () => {
		expect(calculatePayoff([debt(undefined, 500_000, 10, 10_000)], -100)).toBeNull();
	});

	it('debts with same interest rate are both paid off', () => {
		const r = calculatePayoff(
			[debt('Loan A', 300_000, 15, 10_000), debt('Loan B', 500_000, 15, 10_000)],
			50_000
		);
		expect(r!.payoffOrder).toHaveLength(2);
		const last = r!.timeline[r!.timeline.length - 1];
		expect(last.balances.get('Loan A')).toBe(0);
		expect(last.balances.get('Loan B')).toBe(0);
	});

	it('timeline length matches months to payoff', () => {
		const r = calculatePayoff([debt('Loan', 500_000, 10, 20_000)], 20_000);
		expect(r!.timeline).toHaveLength(r!.monthsToPayoff);
	});

	it('lump sum larger than total debt pays off immediately', () => {
		const r = calculatePayoff(
			[debt('Small Debt', 500_000, 10, 10_000)],
			10_000,
			'avalanche',
			5_000_000,
			1
		);
		expect(r!.monthsToPayoff).toBe(1);
	});

	it('single debt has one entry in payoff order', () => {
		const r = calculatePayoff([debt('Only Debt', 300_000, 12, 15_000)], 15_000);
		expect(r!.payoffOrder).toHaveLength(1);
		expect(r!.payoffOrder[0].name).toBe('Only Debt');
	});

	it('matches PHP for every golden case', () => {
		expect(golden.payoff.length).toBeGreaterThan(300);
		for (const c of golden.payoff) {
			const r = calculatePayoff(
				c.in.debts.map((d) => ({
					name: 'name' in d ? d.name : undefined,
					balance: d.balance,
					interestRate: d.interest_rate,
					minimumPayment: d.minimum_payment
				})),
				c.in.total,
				c.in.strategy,
				c.in.lumpSum,
				c.in.lumpSumMonth
			);
			if (c.out === null) {
				expect(r, c.name).toBeNull();
				continue;
			}
			expect(r!.monthsToPayoff, c.name).toBe(c.out.months);
			expect(r!.totalInterestPaid, c.name).toBe(c.out.totalInterest);
			expect(
				r!.payoffOrder.map((p) => ({ name: p.name, month: p.paidOffMonth })),
				c.name
			).toEqual(c.out.payoffOrder);
			expect(r!.timeline.length, c.name).toBe(c.out.timelineLength);
			for (const s of c.out.timelineSample) {
				const m = r!.timeline[s.month - 1];
				expect({ month: m.month, balances: [...m.balances], interest: m.interest }, c.name).toEqual(s);
			}
		}
	});
});
