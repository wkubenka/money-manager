import { isYmd, type Ymd } from '$lib/format/dates';
import { numberFormat } from '$lib/format/phpMath';
import { nameError, requiredAmount, type Validated } from '$lib/forms/fields';
import type { SpendingCategory } from '$lib/spending/category';
import type { ExpenseTab } from './expenseList';
import type { Expense, NewExpense } from './expenses';

export interface ExpenseFields {
	accountId: string;
	date: string;
	merchant: string;
	category: string;
	amount: string;
}

const CATEGORIES: readonly string[] = ['fixed_costs', 'investments', 'savings', 'guilt_free', 'ignored'];

const AMOUNT_MESSAGES = {
	required: 'Enter an amount.',
	numeric: 'Enter an amount, like 42.50.',
	min: 'The amount must be at least $0.01.',
};

export function validateExpense(f: ExpenseFields, accountIds: number[]): Validated<NewExpense, keyof ExpenseFields> {
	const errors: Partial<Record<keyof ExpenseFields, string>> = {};

	const accountId = Number(f.accountId);
	if (f.accountId.trim() === '' || !accountIds.includes(accountId)) errors.accountId = 'Choose an account.';

	const merchant = f.merchant.trim();
	const mErr = nameError(merchant, 'Enter a merchant.');
	if (mErr) errors.merchant = mErr;

	const amount = requiredAmount(f.amount, AMOUNT_MESSAGES);
	if ('error' in amount) errors.amount = amount.error;

	if (!CATEGORIES.includes(f.category)) errors.category = 'Choose a category.';
	if (!isYmd(f.date)) errors.date = 'Enter a date.';

	if (Object.keys(errors).length > 0 || 'error' in amount) return { ok: false, errors };
	return {
		ok: true,
		values: { accountId, merchant, amount: amount.cents, category: f.category as SpendingCategory, date: f.date },
	};
}

/** The add form as it should look when the tab changes or the page loads. */
export function addFieldsFor(tab: ExpenseTab, current: ExpenseFields, accountIds: number[], today: Ymd): ExpenseFields {
	let accountId = current.accountId;
	if (tab.kind === 'account') accountId = String(tab.id);
	if (!accountIds.includes(Number(accountId))) accountId = '';
	return { ...current, accountId, date: current.date === '' ? today : current.date };
}

/** After an add: clear merchant, category and amount; keep account and date. */
export function fieldsAfterAdd(f: ExpenseFields): ExpenseFields {
	return { ...f, merchant: '', category: '', amount: '' };
}

/** The edit form for `e`: amount with 2 decimals and no thousands separators. */
export function expenseEditFields(e: Expense): ExpenseFields {
	return {
		accountId: String(e.accountId),
		date: e.date,
		merchant: e.merchant,
		category: e.category ?? '',
		amount: numberFormat(e.amount / 100, 2).replace(/,/g, ''),
	};
}

/** True when a merchant is entered but no category is chosen yet. */
export function shouldFillCategory(f: ExpenseFields): boolean {
	return f.merchant.trim() !== '' && f.category === '';
}
