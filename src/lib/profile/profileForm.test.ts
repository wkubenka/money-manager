import { describe, expect, it } from 'vitest';
import type { Profile } from './profile';
import { checkEmergencyFundMonths, commitAction, retirementFields, validateRetirement } from './profileForm';

const TODAY = '2026-12-11';
const fields = (o = {}) => ({
	dateOfBirth: '1996-12-11',
	retirementAge: '65',
	expectedReturn: '7',
	withdrawalRate: '4',
	...o
});

describe('retirement settings form', () => {
	it('pre-fills null rates as 0', () => {
		const p: Profile = {
			dateOfBirth: null,
			retirementAge: null,
			expectedReturn: null,
			withdrawalRate: null,
			emergencyFundMonths: 6
		};
		expect(retirementFields(p)).toEqual({
			dateOfBirth: '',
			retirementAge: '',
			expectedReturn: '0',
			withdrawalRate: '0'
		});
		expect(
			retirementFields({
				...p,
				dateOfBirth: '1990-01-02',
				retirementAge: 65,
				expectedReturn: 7,
				withdrawalRate: 3.5
			})
		).toEqual({
			dateOfBirth: '01/02/1990',
			retirementAge: '65',
			expectedReturn: '7',
			withdrawalRate: '3.5'
		});
	});

	it('a birthday today or later is refused', () => {
		for (const d of [TODAY, '2027-01-01', '12/11/2026', '01/01/2027']) {
			const r = validateRetirement(fields({ dateOfBirth: d }), TODAY);
			expect(r).toEqual({ ok: false, errors: { dateOfBirth: 'Enter a date before today.' } });
		}
		expect(validateRetirement(fields({ dateOfBirth: '2026-12-10' }), TODAY).ok).toBe(true);
	});

	it('a birthday is typed straight through as MM/DD/YYYY, with or without separators', () => {
		for (const d of ['05/15/1990', '5/15/1990', '05151990', '1990-05-15']) {
			const r = validateRetirement(fields({ dateOfBirth: d }), TODAY);
			expect(r.ok && r.values.dateOfBirth).toBe('1990-05-15');
		}
	});

	it('a birthday that is not a date asks for the format', () => {
		for (const d of ['nonsense', '02/30/1990', '5/15/90', '13/01/1990']) {
			const r = validateRetirement(fields({ dateOfBirth: d }), TODAY);
			expect(r).toEqual({ ok: false, errors: { dateOfBirth: 'Enter a date like 05/15/1990.' } });
		}
	});

	it('blank fields save as null', () => {
		const r = validateRetirement(
			{ dateOfBirth: ' ', retirementAge: '', expectedReturn: '  ', withdrawalRate: '' },
			TODAY
		);
		expect(r).toEqual({
			ok: true,
			values: { dateOfBirth: null, retirementAge: null, expectedReturn: null, withdrawalRate: null }
		});
	});

	it('accepts valid values', () => {
		expect(
			validateRetirement(fields({ expectedReturn: ' 7.5 ', withdrawalRate: '0' }), TODAY)
		).toEqual({
			ok: true,
			values: { dateOfBirth: '1996-12-11', retirementAge: 65, expectedReturn: 7.5, withdrawalRate: 0 }
		});
	});

	it('refuses age 0, 121 and 6.5, and rates 31, -1 and abc', () => {
		const AGE = 'Use a whole number from 1 to 120.';
		const RATE = 'Use a number from 0 to 30.';
		for (const a of ['0', '121', '6.5']) {
			expect(validateRetirement(fields({ retirementAge: a }), TODAY)).toEqual({
				ok: false,
				errors: { retirementAge: AGE }
			});
		}
		for (const r of ['31', '-1', 'abc']) {
			expect(validateRetirement(fields({ expectedReturn: r, withdrawalRate: r }), TODAY)).toEqual({
				ok: false,
				errors: { expectedReturn: RATE, withdrawalRate: RATE }
			});
		}
	});
});

describe('emergency fund goal', () => {
	it('accepts whole numbers from 3 to 24', () => {
		expect(checkEmergencyFundMonths('9')).toBe(9);
		expect(checkEmergencyFundMonths(' 9 ')).toBe(9);
		expect(checkEmergencyFundMonths('3')).toBe(3);
		expect(checkEmergencyFundMonths('24')).toBe(24);
	});
	it('refuses everything else', () => {
		for (const t of ['2', '0', '25', '', '6.5', 'abc', '-6', '+6']) {
			expect(checkEmergencyFundMonths(t), t).toBeNull();
		}
	});
});

describe('commitAction', () => {
	it('skips an unchanged draft', () => {
		expect(commitAction(fields(), fields())).toBe('skip');
	});

	it('saves a changed draft, valid or not (validation decides what shows)', () => {
		expect(commitAction(fields({ dateOfBirth: '1990-05-15' }), fields())).toBe('save');
		expect(commitAction(fields({ retirementAge: '' }), fields())).toBe('save');
	});

	it('a field reverted to its saved value is unchanged again', () => {
		const saved = fields();
		expect(commitAction(fields({ withdrawalRate: '5' }), saved)).toBe('save');
		expect(commitAction(fields({ withdrawalRate: '4' }), saved)).toBe('skip');
	});
});
