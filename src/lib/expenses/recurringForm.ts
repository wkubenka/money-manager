import type { Validated } from '$lib/forms/fields';
import { amountField, validateShared } from './expenseForm';
import type { RecurringDetails, RecurringExpense } from './recurring';

export interface RecurringFields {
	day: string;
	merchant: string;
	category: string;
	amount: string;
}

export const EMPTY_RECURRING: RecurringFields = { day: '', merchant: '', category: '', amount: '' };

export function validateRecurring(f: RecurringFields): Validated<RecurringDetails, keyof RecurringFields> {
	const shared = validateShared(f);
	const errors: Partial<Record<keyof RecurringFields, string>> = shared.ok ? {} : { ...shared.errors };

	const day = Number(f.day);
	if (!Number.isInteger(day) || day < 1 || day > 31) errors.day = 'Choose a day.';

	if (!shared.ok || errors.day) return { ok: false, errors };
	return { ok: true, values: { ...shared.values, day } };
}

export function recurringEditFields(r: RecurringExpense): RecurringFields {
	return { day: String(r.day), merchant: r.merchant, category: r.category, amount: amountField(r.amount) };
}
