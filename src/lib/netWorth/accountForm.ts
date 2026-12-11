import { isNumeric } from '$lib/format/money';
import { numberFormat, toScale } from '$lib/format/phpMath';
import { nameError, optionalAmountOrNull, requiredAmount, type Validated } from '$lib/forms/fields';
import type { AccountCategory } from './accountCategory';
import type { Account, AccountChange, NewAccount } from './accounts';

export interface AccountFields {
	name: string;
	balance: string;
	minimumPayment: string;
	interestRate: string;
}

export const EMPTY_ACCOUNT_FIELDS: AccountFields = { name: '', balance: '', minimumPayment: '', interestRate: '' };

type Errors = Partial<Record<keyof AccountFields, string>>;

const BALANCE_MESSAGES = {
	required: 'Enter a balance.',
	numeric: 'Enter an amount, like 1,500.00.',
	min: 'Balance must be at least $0.01.',
};

/** Whitespace PHP's numeric strings tolerate around the number. */
const trimRate = (raw: string) => raw.replace(/^[ \t\n\r\v\f]+|[ \t\n\r\v\f]+$/g, '');

/** The interest rate is not sanitized: blank is null, else a number from 0 to 100 kept to 2 decimals. */
function rateValue(raw: string): { rate: number | null } | { error: string } {
	const s = trimRate(raw);
	if (s === '') return { rate: null };
	if (!isNumeric(s)) return { error: 'Enter a rate, like 6.5.' };
	const n = Number(s);
	if (n < 0 || n > 100) return { error: 'Use a rate from 0 to 100.' };
	return { rate: Number(toScale(s, 2)) };
}

interface DebtValues {
	minimumPayment: number | null;
	interestRate: number | null;
}

function debtValues(f: AccountFields, errors: Errors): DebtValues {
	const min = optionalAmountOrNull(f.minimumPayment);
	const rate = rateValue(f.interestRate);
	if ('error' in min) errors.minimumPayment = min.error;
	if ('error' in rate) errors.interestRate = rate.error;
	return {
		minimumPayment: 'cents' in min ? min.cents : null,
		interestRate: 'rate' in rate ? rate.rate : null,
	};
}

export function validateNewAccount(category: AccountCategory, f: AccountFields): Validated<NewAccount, keyof AccountFields> {
	const errors: Errors = {};

	const name = f.name.trim();
	const nErr = nameError(name, 'Enter a name.');
	if (nErr) errors.name = nErr;

	const balance = requiredAmount(f.balance, BALANCE_MESSAGES);
	if ('error' in balance) errors.balance = balance.error;

	const debt: DebtValues =
		category === 'debt' ? debtValues(f, errors) : { minimumPayment: null, interestRate: null };

	if (Object.keys(errors).length > 0 || 'error' in balance) return { ok: false, errors };
	return { ok: true, values: { category, name, balance: balance.cents, ...debt } };
}

/** The edit form for `a`, filled the way the old app did: 2 decimals, no thousands separators. */
export function accountEditFields(a: Account): AccountFields {
	const dollars = (cents: number) => numberFormat(cents / 100, 2).replace(/,/g, '');
	return {
		name: a.name,
		balance: dollars(a.balance),
		minimumPayment: a.minimumPayment === null ? '' : dollars(a.minimumPayment),
		interestRate: a.interestRate === null ? '' : toScale(a.interestRate, 2),
	};
}

export function validateAccountEdit(a: Account, f: AccountFields): Validated<AccountChange, keyof AccountFields> {
	const errors: Errors = {};

	const name = f.name.trim();
	if (!a.isEmergencyFund) {
		const nErr = nameError(name, 'Enter a name.');
		if (nErr) errors.name = nErr;
	}

	const balance = requiredAmount(f.balance, BALANCE_MESSAGES);
	if ('error' in balance) errors.balance = balance.error;

	const debt: Partial<DebtValues> = a.category === 'debt' ? debtValues(f, errors) : {};

	if (Object.keys(errors).length > 0 || 'error' in balance) return { ok: false, errors };
	const values: AccountChange = { balance: balance.cents, ...debt };
	if (!a.isEmergencyFund) values.name = name;
	return { ok: true, values };
}
