import { describe, expect, it } from 'vitest';
import type { Expense } from './expenses';
import { addFieldsFor, expenseEditFields, fieldsAfterAdd, shouldFillCategory, validateExpense, type ExpenseFields } from './expenseForm';

const full: ExpenseFields = { accountId: '3', date: '2026-02-10', merchant: 'Cafe', category: 'guilt_free', amount: '4.50' };

describe('validateExpense', () => {
	it('accepts a full expense', () => {
		const r = validateExpense(
			{ accountId: '3', date: '2026-02-10', merchant: " Trader Joe's ", category: 'fixed_costs', amount: '$1,500.99' },
			[3],
		);
		expect(r).toEqual({
			ok: true,
			values: { accountId: 3, merchant: "Trader Joe's", amount: 150099, category: 'fixed_costs', date: '2026-02-10' },
		});
	});
	it('requires each field', () => {
		const empty: ExpenseFields = { accountId: '', date: '', merchant: '', category: '', amount: '' };
		expect(validateExpense(empty, [3])).toEqual({
			ok: false,
			errors: {
				accountId: 'Choose an account.',
				merchant: 'Enter a merchant.',
				amount: 'Enter an amount.',
				category: 'Choose a category.',
				date: 'Enter a date.',
			},
		});
	});
	it('reports numeric and minimum amount messages and a long merchant', () => {
		expect(validateExpense({ ...full, amount: 'abc' }, [3])).toEqual({ ok: false, errors: { amount: 'Enter an amount, like 42.50.' } });
		expect(validateExpense({ ...full, amount: '0' }, [3])).toEqual({ ok: false, errors: { amount: 'The amount must be at least $0.01.' } });
		const r = validateExpense({ ...full, merchant: 'x'.repeat(256) }, [3]);
		expect(r.ok).toBe(false);
	});
	it('rejects an account that no longer exists', () => {
		expect(validateExpense(full, [4])).toEqual({ ok: false, errors: { accountId: 'Choose an account.' } });
	});
	it('accepts ignored', () => {
		const r = validateExpense({ ...full, category: 'ignored' }, [3]);
		expect(r.ok && r.values.category).toBe('ignored');
	});
	it('rejects an unknown category', () => {
		expect(validateExpense({ ...full, category: 'fun' }, [3])).toEqual({ ok: false, errors: { category: 'Choose a category.' } });
	});
	it('rejects an impossible date', () => {
		expect(validateExpense({ ...full, date: '2026-02-30' }, [3])).toEqual({ ok: false, errors: { date: 'Enter a date.' } });
	});
});

describe('addFieldsFor', () => {
	const blank: ExpenseFields = { accountId: '', date: '', merchant: '', category: '', amount: '' };
	it('selects the account on an account tab', () => {
		expect(addFieldsFor({ kind: 'account', id: 5 }, blank, [3, 5], '2026-03-01')).toEqual({ ...blank, accountId: '5', date: '2026-03-01' });
	});
	it('clears a deleted account', () => {
		expect(addFieldsFor({ kind: 'all' }, { ...full, accountId: '9' }, [3], '2026-03-01')).toEqual({ ...full, accountId: '' });
	});
	it('fills a blank date and keeps the rest', () => {
		expect(addFieldsFor({ kind: 'all' }, { ...full, date: '' }, [3], '2026-03-01')).toEqual({ ...full, date: '2026-03-01' });
	});
});

describe('fieldsAfterAdd', () => {
	it('keeps account and date', () => {
		expect(fieldsAfterAdd(full)).toEqual({ accountId: '3', date: '2026-02-10', merchant: '', category: '', amount: '' });
	});
});

describe('expenseEditFields', () => {
	it('shows the amount with 2 decimals and no separators', () => {
		const e: Expense = { id: 1, accountId: 3, merchant: 'Cafe', amount: 123450, category: 'savings', date: '2026-02-10', isImported: false, referenceNumber: null };
		expect(expenseEditFields(e)).toEqual({ accountId: '3', date: '2026-02-10', merchant: 'Cafe', category: 'savings', amount: '1234.50' });
	});
});

describe('shouldFillCategory', () => {
	it('fills the category only when it is empty and the merchant is not', () => {
		expect(shouldFillCategory({ ...full, category: '' })).toBe(true);
		expect(shouldFillCategory({ ...full, category: 'savings' })).toBe(false);
		expect(shouldFillCategory({ ...full, merchant: '  ', category: '' })).toBe(false);
	});
});

describe('addFieldsFor on a new day', () => {
	const typed = { ...full, date: '2026-12-31' };
	it('moves on a date the form filled in itself', () => {
		expect(addFieldsFor({ kind: 'all' }, typed, [3], '2027-01-01', '2026-12-31')).toEqual({ ...typed, date: '2027-01-01' });
	});
	it('leaves a date the person chose', () => {
		expect(addFieldsFor({ kind: 'all' }, typed, [3], '2027-01-01', '2026-12-30').date).toBe('2026-12-31');
	});
});
