import { describe, expect, it } from 'vitest';
import golden from '$lib/testing/fixtures/net-worth-dashboard.golden.json';
import { floatToString, intRound, numberFormat, phpRound, toScale } from './phpMath';

describe('phpMath', () => {
	it('round matches PHP 8.3', () => {
		for (const c of golden.round) expect(phpRound(c.in, c.places)).toBe(c.out);
	});
	it('number_format matches PHP 8.3', () => {
		for (const c of golden.numberFormat) expect(numberFormat(c.in, c.decimals)).toBe(c.out);
	});
	it('round to a whole percent prints like PHP', () => {
		for (const c of golden.pill) expect(floatToString(phpRound(c.percent))).toBe(c.out);
	});
	it('intRound never returns negative zero', () => {
		expect(Object.is(intRound(-0.4), 0)).toBe(true);
		expect(intRound(2.5)).toBe(3);
		expect(intRound(-2.5)).toBe(-3);
	});
	it('intRound gives 0 for a non-finite value like the (int) cast', () => {
		expect(intRound(Infinity)).toBe(0);
		expect(intRound(-Infinity)).toBe(0);
		expect(intRound(NaN)).toBe(0);
	});
	it('intRound truncates huge values like the (int) cast', () => {
		expect(intRound(1045148452160260.9)).toBe(1045148452160260);
		expect(intRound(-1045148452160260.9)).toBe(-1045148452160260);
	});
	it.each([
		['24.99', 2, '24.99'],
		['6.5', 2, '6.50'],
		['5.555', 2, '5.56'],
		['1e1', 2, '10.00'],
		['0', 2, '0.00'],
		['.5', 2, '0.50'],
		['+5', 2, '5.00'],
		[' 7 ', 2, '7.00'],
		['-0.005', 2, '-0.01'],
		['7.25', 1, '7.3'],
		['7.0', 1, '7.0'],
		['100', 2, '100.00'],
		[5.555, 2, '5.56'],
		[6.5, 2, '6.50'],
	])('toScale(%j, %i) is %s', (v, p, out) => expect(toScale(v, p)).toBe(out));
	it('toScale rejects non-numeric input', () => {
		expect(() => toScale('abc', 2)).toThrow();
	});
});
