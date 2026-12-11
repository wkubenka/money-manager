import { parseTypedDate, typedDate } from '../format/dates';
import { isNumeric } from '../format/money';
import type { Validated } from '../forms/fields';
import type { Ymd } from '../format/dates';
import type { Profile, RetirementSettings } from './profile';
import { assumedRate } from './retirement';

export interface RetirementFields {
	dateOfBirth: string;
	retirementAge: string;
	expectedReturn: string;
	withdrawalRate: string;
}

/** Whether a commit has anything to save: a draft equal to what the editor last held changes nothing. */
export function commitAction(draft: RetirementFields, saved: RetirementFields): 'save' | 'skip' {
	return draft.dateOfBirth === saved.dateOfBirth &&
		draft.retirementAge === saved.retirementAge &&
		draft.expectedReturn === saved.expectedReturn &&
		draft.withdrawalRate === saved.withdrawalRate
		? 'skip'
		: 'save';
}

/** As the old `mount()`: a NULL rate pre-fills 0, so the next save writes 0. */
export function retirementFields(p: Profile): RetirementFields {
	return {
		dateOfBirth: p.dateOfBirth === null ? '' : typedDate(p.dateOfBirth),
		retirementAge: p.retirementAge === null ? '' : String(p.retirementAge),
		expectedReturn: String(assumedRate(p.expectedReturn)),
		withdrawalRate: String(assumedRate(p.withdrawalRate))
	};
}

const BIRTHDAY = 'Enter a date before today.';
const BIRTHDAY_FORMAT = 'Enter a date like 05/15/1990.';
const AGE = 'Use a whole number from 1 to 120.';
const RATE = 'Use a number from 0 to 30.';

function rateValue(raw: string): { value: number | null } | { error: string } {
	const text = raw.trim();
	if (text === '') return { value: null };
	if (!isNumeric(text)) return { error: RATE };
	const n = Number(text);
	return n >= 0 && n <= 30 ? { value: n } : { error: RATE };
}

export function validateRetirement(
	f: RetirementFields,
	today: Ymd
): Validated<RetirementSettings, keyof RetirementFields> {
	const errors: Partial<Record<keyof RetirementFields, string>> = {};

	const birthday = f.dateOfBirth.trim();
	let dateOfBirth: Ymd | null = null;
	if (birthday !== '') {
		const typed = parseTypedDate(birthday);
		if (typed === null) errors.dateOfBirth = BIRTHDAY_FORMAT;
		else if (typed < today) dateOfBirth = typed;
		else errors.dateOfBirth = BIRTHDAY;
	}

	const ageText = f.retirementAge.trim();
	let retirementAge: number | null = null;
	if (ageText !== '') {
		const age = /^[+-]?\d+$/.test(ageText) ? Number(ageText) : NaN;
		if (age >= 1 && age <= 120) retirementAge = age;
		else errors.retirementAge = AGE;
	}

	const expected = rateValue(f.expectedReturn);
	if ('error' in expected) errors.expectedReturn = expected.error;
	const withdrawal = rateValue(f.withdrawalRate);
	if ('error' in withdrawal) errors.withdrawalRate = withdrawal.error;

	if (Object.keys(errors).length > 0 || 'error' in expected || 'error' in withdrawal) {
		return { ok: false, errors };
	}
	return {
		ok: true,
		values: {
			dateOfBirth,
			retirementAge,
			expectedReturn: expected.value,
			withdrawalRate: withdrawal.value
		}
	};
}

/** A whole number of months from 3 to 24, or null to revert the field. */
export function checkEmergencyFundMonths(text: string): number | null {
	const t = text.trim();
	if (!/^\d+$/.test(t)) return null;
	const n = Number(t);
	return n >= 3 && n <= 24 ? n : null;
}
