import { describe, expect, it } from 'vitest';
import { EMPTY_RECURRING, recurringEditFields, validateRecurring, type RecurringFields } from './recurringForm';

const gym: RecurringFields = { day: '31', merchant: ' Gym ', category: 'guilt_free', amount: '50' };

describe('validateRecurring', () => {
	it('accepts a full item', () => {
		expect(validateRecurring(gym)).toEqual({
			ok: true,
			values: { day: 31, merchant: 'Gym', category: 'guilt_free', amount: 5000 }
		});
	});

	it('accepts Ignored', () => {
		expect(validateRecurring({ ...gym, category: 'ignored' })).toMatchObject({ ok: true });
	});

	it('requires each field', () => {
		expect(validateRecurring(EMPTY_RECURRING)).toEqual({
			ok: false,
			errors: {
				day: 'Choose a day.',
				merchant: 'Enter a merchant.',
				category: 'Choose a category.',
				amount: 'Enter an amount.'
			}
		});
	});

	it.each(['0', '32', '1.5', 'x'])('refuses day %s', (day) => {
		expect(validateRecurring({ ...gym, day })).toEqual({ ok: false, errors: { day: 'Choose a day.' } });
	});

	it('refuses an amount of 0', () => {
		expect(validateRecurring({ ...gym, amount: '0' })).toEqual({
			ok: false,
			errors: { amount: 'The amount must be at least $0.01.' }
		});
	});
});

describe('recurringEditFields', () => {
	it('fills the form from an item', () => {
		expect(
			recurringEditFields({ id: 1, accountId: 2, merchant: 'Rent', category: 'fixed_costs', amount: 220000, day: 1 })
		).toEqual({ day: '1', merchant: 'Rent', category: 'fixed_costs', amount: '2200.00' });
	});
});
