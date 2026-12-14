import { describe, expect, it } from 'vitest';
import type { Profile, RetirementSettings } from './profile';
import {
	checkEmergencyFundMonths,
	commitAction,
	refillDraft,
	retirementCommits,
	retirementFields,
	validateRetirement,
	type RetirementFields
} from './profileForm';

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
			dateOfBirth: '1990-01-02',
			retirementAge: '65',
			expectedReturn: '7',
			withdrawalRate: '3.5'
		});
	});

	it('a birthday before 1900 is refused, so a half-typed year like 0019 never saves', () => {
		for (const d of ['0001-05-15', '0019-05-15', '0199-05-15', '1899-12-31']) {
			const r = validateRetirement(fields({ dateOfBirth: d }), TODAY);
			expect(r).toEqual({ ok: false, errors: { dateOfBirth: 'Enter a date in 1900 or later.' } });
		}
		expect(validateRetirement(fields({ dateOfBirth: '1900-01-01' }), TODAY).ok).toBe(true);
	});

	it('a birthday today or later is refused', () => {
		for (const d of [TODAY, '2027-01-01', 'nonsense']) {
			const r = validateRetirement(fields({ dateOfBirth: d }), TODAY);
			expect(r).toEqual({ ok: false, errors: { dateOfBirth: 'Enter a date before today.' } });
		}
		expect(validateRetirement(fields({ dateOfBirth: '2026-12-10' }), TODAY).ok).toBe(true);
	});

	it('a partly filled birthday is refused, though its value is as empty as a cleared one', () => {
		const r = validateRetirement(fields({ dateOfBirth: '' }), TODAY, { birthdayIncomplete: true });
		expect(r).toEqual({ ok: false, errors: { dateOfBirth: 'Enter a complete date.' } });
		expect(validateRetirement(fields({ dateOfBirth: '' }), TODAY, { birthdayIncomplete: false })).toEqual({
			ok: true,
			values: { dateOfBirth: null, retirementAge: 65, expectedReturn: 7, withdrawalRate: 4 }
		});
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

describe('refillDraft', () => {
	it('takes the reloaded value for each field nobody typed in, and keeps the typed ones', () => {
		const filled = fields();
		const draft = fields({ retirementAge: '60' });
		const reloaded = fields({ expectedReturn: '6.5', retirementAge: '67', dateOfBirth: '1990-01-01' });
		expect(refillDraft(draft, filled, reloaded)).toEqual({
			dateOfBirth: '1990-01-01',
			retirementAge: '60',
			expectedReturn: '6.5',
			withdrawalRate: '4'
		});
	});

	it('an untouched draft becomes the reloaded values', () => {
		const reloaded = fields({ withdrawalRate: '3.5' });
		expect(refillDraft(fields(), fields(), reloaded)).toEqual(reloaded);
	});

	it('a cleared field counts as typed in', () => {
		const draft = fields({ dateOfBirth: '' });
		expect(refillDraft(draft, fields(), fields({ dateOfBirth: '1980-02-02' })).dateOfBirth).toBe('');
	});
});

describe('retirementCommits', () => {
	/** The editor around `retirementCommits`, with the date control's `badInput` and writability as flags. */
	function editor(filled: RetirementFields, { canWrite = true } = {}) {
		const state = { draft: { ...filled }, birthdayIncomplete: false };
		const writes: RetirementSettings[] = [];
		const shown: Partial<Record<keyof RetirementFields, string>>[] = [];
		let reloads = 0;
		const commits = retirementCommits({
			filled,
			getDraft: () => ({ ...state.draft }),
			setDraft: (next) => (state.draft = next),
			today: TODAY,
			birthdayIncomplete: () => state.birthdayIncomplete,
			canWrite: () => canWrite,
			showErrors: (errors) => shown.push(errors),
			write: async (values) => {
				writes.push(values);
				return true;
			},
			afterSave: () => {
				reloads++;
			}
		});
		return { state, commits, writes, shown, reloads: () => reloads };
	}

	it('saves a changed field, then reloads', async () => {
		const e = editor(fields());
		e.state.draft.retirementAge = '70';
		await e.commits.commit();
		expect(e.writes).toEqual([
			{ dateOfBirth: '1996-12-11', retirementAge: 70, expectedReturn: 7, withdrawalRate: 4 }
		]);
		expect(e.shown).toEqual([{}]);
		expect(e.reloads()).toBe(1);
	});

	it('keeps a stored birthday when only part of it is cleared (#16)', async () => {
		const e = editor(fields());
		// WebKit reads a date control with its month cleared as ''.
		e.state.draft.dateOfBirth = '';
		e.state.birthdayIncomplete = true;
		await e.commits.commit();
		expect(e.writes).toEqual([]);
		expect(e.shown).toEqual([{ dateOfBirth: 'Enter a complete date.' }]);
	});

	it('says so when a birthday is partly typed and none is stored', async () => {
		const e = editor(fields({ dateOfBirth: '' }));
		e.state.birthdayIncomplete = true;
		await e.commits.commit();
		expect(e.writes).toEqual([]);
		expect(e.shown).toEqual([{ dateOfBirth: 'Enter a complete date.' }]);
	});

	it('saves a fully cleared birthday as none', async () => {
		const e = editor(fields());
		e.state.draft.dateOfBirth = '';
		await e.commits.commit();
		expect(e.writes).toEqual([
			{ dateOfBirth: null, retirementAge: 65, expectedReturn: 7, withdrawalRate: 4 }
		]);
	});

	it('writes nothing for an unchanged draft, and clears its errors', async () => {
		const e = editor(fields());
		await e.commits.commit();
		expect(e.writes).toEqual([]);
		expect(e.shown).toEqual([{}]);
		expect(e.reloads()).toBe(0);
	});

	it('writes nothing and shows nothing while the file is read-only', async () => {
		const e = editor(fields(), { canWrite: false });
		e.state.draft.retirementAge = 'abc';
		await e.commits.commit();
		expect(e.writes).toEqual([]);
		expect(e.shown).toEqual([]);
	});

	it('a reload refills only the fields nobody typed in (#15)', () => {
		const e = editor(fields());
		e.state.draft.retirementAge = '60';
		e.commits.reload(fields({ retirementAge: '67', expectedReturn: '6.5' }));
		expect(e.state.draft).toEqual(fields({ retirementAge: '60', expectedReturn: '6.5' }));
	});
});
