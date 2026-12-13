import { describe, expect, it } from 'vitest';
import { rawDollars } from '../format/money';
import type { AccountCategory } from './accountCategory';
import {
	barSegments,
	categoryTotals,
	categoryTotalText,
	debtMetaText,
	legend,
	netWorthOf,
	netWorthText
} from './netWorthMath';

const acct = (category: AccountCategory, balance: number) => ({ category, balance });

describe('net worth math', () => {
	it('net worth is assets + investments + savings - debt', () => {
		const t = categoryTotals([
			acct('assets', 50000000),
			acct('investments', 10000000),
			acct('savings', 2000000),
			acct('debt', 30000000)
		]);
		expect(netWorthOf(t)).toBe(32000000);
		expect(netWorthText(32000000)).toBe('$320,000');
	});
	it('net worth can be negative', () => {
		const n = netWorthOf(categoryTotals([acct('assets', 1000000), acct('debt', 5000000)]));
		expect(n).toBe(-4000000);
		expect(netWorthText(n)).toBe('-$40,000');
	});
	it('net worth is zero with no accounts', () => {
		expect(netWorthOf(categoryTotals([]))).toBe(0);
		expect(netWorthText(0)).toBe('$0');
		expect(barSegments(categoryTotals([]))).toEqual([]);
	});
	it('category totals and their text', () => {
		const t = categoryTotals([
			acct('assets', 30000000),
			acct('assets', 20000000),
			acct('debt', 30000000)
		]);
		expect(t).toEqual({ assets: 50000000, investments: 0, savings: 0, debt: 30000000 });
		expect(categoryTotalText('assets', t.assets)).toBe('$500,000');
		expect(categoryTotalText('debt', t.debt)).toBe('−$300,000');
		expect(categoryTotalText('debt', 0)).toBe('$0');
	});
	it('bar segments use absolute values', () => {
		expect(barSegments({ assets: 300, investments: 0, savings: 100, debt: 400 })).toEqual([
			{ category: 'assets', percent: 37.5 },
			{ category: 'savings', percent: 12.5 },
			{ category: 'debt', percent: 50 }
		]);
	});
	it('legend colors debt by page', () => {
		const zero = { assets: 0, investments: 0, savings: 0, debt: 0 };
		expect(legend(zero, 'netWorth').find((r) => r.category === 'debt')!.red).toBe(false);
		expect(legend(zero, 'dashboard').find((r) => r.category === 'debt')!.red).toBe(true);
		expect(legend({ ...zero, debt: 20000000 }, 'netWorth').map((r) => r.amountText)).toEqual([
			'$0',
			'$0',
			'$0',
			'$200,000'
		]);
	});
	it.each([
		[{ minimumPayment: 15000, interestRate: 24.99 }, '24.99% APR · $150/mo min'],
		[{ minimumPayment: null, interestRate: 6.5 }, '6.50% APR'],
		[{ minimumPayment: 20000, interestRate: null }, '$200/mo min'],
		[{ minimumPayment: 0, interestRate: 0 }, '0.00% APR'],
		[{ minimumPayment: 15050, interestRate: 5.555 }, '5.56% APR · $151/mo min'],
		[{ minimumPayment: 0, interestRate: null }, null]
	])('debtMetaText(%j) is %j', (a, out) => expect(debtMetaText(a)).toBe(out));
	it('renders imported oddities', () => {
		const t = categoryTotals([acct('assets', -50000), acct('savings', 0)]);
		expect(categoryTotalText('assets', t.assets)).toBe('$-500');
		expect(rawDollars(-50000)).toBe('$-500');
		expect(barSegments(t)).toEqual([{ category: 'assets', percent: 100 }]);
	});
});
