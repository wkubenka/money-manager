import { describe, expect, it } from 'vitest';
import golden from '../spending/fixtures/spending-plans.golden.json';
import {
	centsToInput,
	dollarsToCents,
	formatCents,
	formatDollars,
	formatPercent,
	isNumeric,
	rawDollars,
	sanitizeMoneyInput
} from './money';

describe('money helpers', () => {
	it('formats cents like the old format_cents', () => {
		expect(formatCents(0)).toBe('0');
		expect(formatCents(50000)).toBe('500');
		expect(formatCents(1234500)).toBe('12,345');
		expect(formatCents(12345, 2)).toBe('123.45');
		expect(formatCents(9999, 1)).toBe('100.0');
		expect(formatCents(1, 2)).toBe('0.01');
		expect(formatCents(-50000)).toBe('-500');
		expect(formatCents(100000000)).toBe('1,000,000');
		expect(formatCents(150)).toBe('2');
		expect(formatCents(-150)).toBe('-2');
		expect(formatCents(-49)).toBe('0'); // never "-0"
	});
	it('matches PHP number_format on every golden case', () => {
		for (const c of golden.formatCents)
			expect(formatCents(c.cents, c.decimals as 0 | 1 | 2)).toBe(c.out);
	});
	it('formats signed whole dollars with a true minus sign', () => {
		expect(formatDollars(450000)).toBe('$4,500');
		expect(formatDollars(-50000)).toBe('−$500');
		expect(formatDollars(1250)).toBe('$13');
	});
	it('sanitizes, checks and converts money input like the old app on every golden case', () => {
		for (const m of golden.money) {
			expect(sanitizeMoneyInput(m.in)).toBe(m.sanitized);
			expect(isNumeric(m.sanitized)).toBe(m.numeric);
			if (m.numeric) expect(dollarsToCents(m.sanitized)).toBe(m.cents);
		}
	});
	it('puts cents into an input the way the edit page pre-fills', () => {
		expect(centsToInput(500000)).toBe('5000');
		expect(centsToInput(150050)).toBe('1500.5');
		expect(centsToInput(150005)).toBe('1500.05');
	});
	it('prints percents like PHP floats', () => {
		expect(formatPercent(50)).toBe('50');
		expect(formatPercent(57.5)).toBe('57.5');
		expect(formatPercent(-12.5)).toBe('-12.5');
		expect(formatPercent(-0)).toBe('0');
	});
	it('prints raw dollars with the sign after the $', () => {
		expect(rawDollars(50000)).toBe('$500');
		expect(rawDollars(-50000)).toBe('$-500');
		expect(rawDollars(12345, 2)).toBe('$123.45');
		expect(rawDollars(0)).toBe('$0');
	});
});
