import { isYmd } from '../format/dates';
import { isNumeric } from '../format/money';
import type { Validated } from '../forms/fields';
import type { Ymd } from '../format/dates';
import { draftCommits, type DraftCommits } from '../ui/draftCommits';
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

/**
 * The draft after the profile reloads: each field still showing what it was filled with (nobody typed in it) takes
 * the reloaded value, and typed fields stay as typed.
 */
export function refillDraft(
	draft: RetirementFields,
	filled: RetirementFields,
	next: RetirementFields
): RetirementFields {
	const pick = (k: keyof RetirementFields) => (draft[k] === filled[k] ? next[k] : draft[k]);
	return {
		dateOfBirth: pick('dateOfBirth'),
		retirementAge: pick('retirementAge'),
		expectedReturn: pick('expectedReturn'),
		withdrawalRate: pick('withdrawalRate')
	};
}

/** As the old `mount()`: a NULL rate pre-fills 0, so the next save writes 0. */
export function retirementFields(p: Profile): RetirementFields {
	return {
		dateOfBirth: p.dateOfBirth ?? '',
		retirementAge: p.retirementAge === null ? '' : String(p.retirementAge),
		expectedReturn: String(assumedRate(p.expectedReturn)),
		withdrawalRate: String(assumedRate(p.withdrawalRate))
	};
}

const BIRTHDAY = 'Enter a date before today.';
/** WebKit's date control holds years like 0019 while the year is typed; a blur then must not save one. */
const BIRTHDAY_EARLY = 'Enter a date in 1900 or later.';
/** WebKit reports a date control with only some parts filled as '', the same as a cleared one. */
const BIRTHDAY_INCOMPLETE = 'Enter a complete date.';
const AGE = 'Use a whole number from 1 to 120.';
const RATE = 'Use a number from 0 to 30.';

function rateValue(raw: string): { value: number | null } | { error: string } {
	const text = raw.trim();
	if (text === '') return { value: null };
	if (!isNumeric(text)) return { error: RATE };
	const n = Number(text);
	return n >= 0 && n <= 30 ? { value: n } : { error: RATE };
}

/**
 * `birthdayIncomplete`: the date control is partly filled (its `validity.badInput`). Its value is then '', which
 * would otherwise mean no birthday and erase the stored one.
 */
export function validateRetirement(
	f: RetirementFields,
	today: Ymd,
	{ birthdayIncomplete = false }: { birthdayIncomplete?: boolean } = {}
): Validated<RetirementSettings, keyof RetirementFields> {
	const errors: Partial<Record<keyof RetirementFields, string>> = {};

	const birthday = f.dateOfBirth.trim();
	let dateOfBirth: Ymd | null = null;
	if (birthdayIncomplete) errors.dateOfBirth = BIRTHDAY_INCOMPLETE;
	else if (birthday !== '') {
		if (!isYmd(birthday) || birthday >= today) errors.dateOfBirth = BIRTHDAY;
		else if (birthday < '1900-01-01') errors.dateOfBirth = BIRTHDAY_EARLY;
		else dateOfBirth = birthday;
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

/**
 * The retirement editor's saves as its fields commit. The editor reads the DOM and writes the file; every rule about
 * what a commit does is here.
 *
 * `birthdayIncomplete` reads the date control's `validity.badInput`. A partly filled birthday reads as '', so it
 * counts as changed (its message must show even when no birthday is stored) and never saves as no birthday.
 * `canWrite` false (read-only) writes nothing and shows nothing. `write` stores checked values; true once written.
 */
export function retirementCommits(options: {
	filled: RetirementFields;
	getDraft: () => RetirementFields;
	setDraft: (draft: RetirementFields) => void;
	today: Ymd;
	birthdayIncomplete: () => boolean;
	canWrite: () => boolean;
	showErrors: (errors: Partial<Record<keyof RetirementFields, string>>) => void;
	write: (values: RetirementSettings) => Promise<boolean>;
	afterSave: () => void | Promise<void>;
}): DraftCommits<RetirementFields> {
	const { today, birthdayIncomplete, canWrite, showErrors, write } = options;
	return draftCommits<RetirementFields>({
		filled: options.filled,
		getDraft: options.getDraft,
		setDraft: options.setDraft,
		refill: refillDraft,
		// Nothing changed since the last save or load (tabbing through, Enter then blur): no write, no publish.
		changed: (draft, filled) => birthdayIncomplete() || commitAction(draft, filled) === 'save',
		onUnchanged: () => showErrors({}),
		// The errors show before the first await, so the card sees them in the same flush as the blur.
		save: async (draft) => {
			if (!canWrite()) return false;
			const result = validateRetirement(draft, today, { birthdayIncomplete: birthdayIncomplete() });
			showErrors(result.ok ? {} : result.errors);
			return result.ok && (await write(result.values));
		},
		afterSave: options.afterSave
	});
}

/** A whole number of months from 3 to 24, or null to revert the field. */
export function checkEmergencyFundMonths(text: string): number | null {
	const t = text.trim();
	if (!/^\d+$/.test(t)) return null;
	const n = Number(t);
	return n >= 3 && n <= 24 ? n : null;
}
