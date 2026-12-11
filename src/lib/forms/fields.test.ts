import { describe, expect, it } from 'vitest';
import { TOO_LARGE, optionalAmount, optionalAmountOrNull, requiredAmount } from './fields';

const messages = { required: 'r', numeric: 'n', min: 'm' };

describe('amounts too large for integer cents', () => {
	it('requiredAmount refuses infinity and unsafe values', () => {
		expect(requiredAmount('1e400', messages)).toEqual({ error: TOO_LARGE });
		expect(requiredAmount('1e20', messages)).toEqual({ error: TOO_LARGE });
		expect(requiredAmount('1500.50', messages)).toEqual({ cents: 150050 });
	});
	it('optionalAmount refuses infinity and unsafe values', () => {
		expect(optionalAmount('1e400')).toEqual({ error: TOO_LARGE });
		expect(optionalAmount('1e20')).toEqual({ error: TOO_LARGE });
		expect(optionalAmount('')).toEqual({ cents: 0 });
	});
	it('optionalAmountOrNull refuses infinity and unsafe values', () => {
		expect(optionalAmountOrNull('1e400')).toEqual({ error: TOO_LARGE });
		expect(optionalAmountOrNull('1e20')).toEqual({ error: TOO_LARGE });
		expect(optionalAmountOrNull('')).toEqual({ cents: null });
	});
	it('still reports a negative before too large', () => {
		expect(optionalAmount('-1e400')).toEqual({ error: "This can't be negative." });
	});
});
