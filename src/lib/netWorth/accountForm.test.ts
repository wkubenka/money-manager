import { describe, expect, it } from 'vitest';
import type { Account } from './accounts';
import { EMPTY_ACCOUNT_FIELDS, accountEditFields, validateAccountEdit, validateNewAccount } from './accountForm';

const debt: Account = {
	id: 1,
	category: 'debt',
	name: 'Loan',
	balance: 2000000,
	sortOrder: 0,
	isEmergencyFund: false,
	minimumPayment: 20000,
	interestRate: 6.5,
};
const fund: Account = { ...debt, category: 'savings', name: 'Emergency Fund', isEmergencyFund: true, minimumPayment: null, interestRate: null };
const asset: Account = { ...debt, category: 'assets', name: 'House', minimumPayment: null, interestRate: null };

describe('validateNewAccount', () => {
	it('requires a name', () => {
		const r = validateNewAccount('assets', { ...EMPTY_ACCOUNT_FIELDS, name: '', balance: '100.00' });
		expect(r).toEqual({ ok: false, errors: { name: 'Enter a name.' } });
	});
	it('rejects a name over 255 characters', () => {
		const r = validateNewAccount('assets', { ...EMPTY_ACCOUNT_FIELDS, name: 'x'.repeat(256), balance: '1' });
		expect(r.ok).toBe(false);
	});
	it('requires a balance', () => {
		const r = validateNewAccount('assets', { ...EMPTY_ACCOUNT_FIELDS, name: 'House', balance: '' });
		expect(r).toEqual({ ok: false, errors: { balance: 'Enter a balance.' } });
	});
	it('reports numeric and minimum balance messages', () => {
		const f = { ...EMPTY_ACCOUNT_FIELDS, name: 'House' };
		expect(validateNewAccount('assets', { ...f, balance: 'abc' })).toEqual({
			ok: false,
			errors: { balance: 'Enter an amount, like 1,500.00.' },
		});
		expect(validateNewAccount('assets', { ...f, balance: '0' })).toEqual({
			ok: false,
			errors: { balance: 'Balance must be at least $0.01.' },
		});
	});
	it('trims the name and stores cents', () => {
		const r = validateNewAccount('assets', { ...EMPTY_ACCOUNT_FIELDS, name: ' House ', balance: '250000.00' });
		expect(r).toEqual({ ok: true, values: { category: 'assets', name: 'House', balance: 25000000, minimumPayment: null, interestRate: null } });
	});
	it('adds a debt with minimum payment and rate', () => {
		const r = validateNewAccount('debt', { name: 'Credit Card', balance: '5000.00', minimumPayment: '150.00', interestRate: '24.99' });
		expect(r).toEqual({ ok: true, values: { category: 'debt', name: 'Credit Card', balance: 500000, minimumPayment: 15000, interestRate: 24.99 } });
	});
	it('makes the debt fields optional', () => {
		const r = validateNewAccount('debt', { ...EMPTY_ACCOUNT_FIELDS, name: 'Mortgage', balance: '200000.00' });
		expect(r.ok && r.values.minimumPayment).toBeNull();
		expect(r.ok && r.values.interestRate).toBeNull();
	});
	it('refuses a rate over 100', () => {
		const r = validateNewAccount('debt', { name: 'Card', balance: '5', minimumPayment: '', interestRate: '150' });
		expect(r).toEqual({ ok: false, errors: { interestRate: 'Use a rate from 0 to 100.' } });
	});
	it('reports a non-numeric rate and minimum payment', () => {
		const r = validateNewAccount('debt', { name: 'Card', balance: '5', minimumPayment: 'x', interestRate: '5%' });
		expect(r).toEqual({
			ok: false,
			errors: { minimumPayment: 'Enter an amount, like 150.00.', interestRate: 'Enter a rate, like 6.5.' },
		});
		const neg = validateNewAccount('debt', { name: 'Card', balance: '5', minimumPayment: '-1', interestRate: '' });
		expect(neg).toEqual({ ok: false, errors: { minimumPayment: "This can't be negative." } });
	});
	it('ignores the debt fields for other categories', () => {
		const r = validateNewAccount('assets', { name: 'House', balance: '5', minimumPayment: 'junk', interestRate: '999' });
		expect(r).toEqual({ ok: true, values: { category: 'assets', name: 'House', balance: 500, minimumPayment: null, interestRate: null } });
	});
	it.each([['$1,500.50', 150050], [' 1500 ', 150000], ['1e3', 100000], ['0.014', 1]])('balance %j is %i cents', (raw, cents) => {
		const r = validateNewAccount('assets', { ...EMPTY_ACCOUNT_FIELDS, name: 'House', balance: raw });
		expect(r.ok && r.values.balance).toBe(cents);
	});
	it.each(['0', '0.005', '-5', 'abc', '(500)', '5k', ''])('balance %j is refused', (raw) => {
		expect(validateNewAccount('assets', { ...EMPTY_ACCOUNT_FIELDS, name: 'House', balance: raw }).ok).toBe(false);
	});
	it.each([['24.99', 24.99], ['5.555', 5.56], ['0', 0], ['', null], ['1e1', 10]])('rate %j is stored as %j', (raw, rate) => {
		const r = validateNewAccount('debt', { name: 'Card', balance: '5000', minimumPayment: '', interestRate: raw });
		expect(r.ok && r.values.interestRate).toBe(rate);
	});
	it.each(['5%', '1,5', '150', '-1'])('rate %j is refused', (raw) => {
		expect(validateNewAccount('debt', { name: 'Card', balance: '5000', minimumPayment: '', interestRate: raw }).ok).toBe(false);
	});
	it.each(['1e400', '1e20'])('refuses %j as a balance and as a minimum payment', (raw) => {
		const tooLarge = 'That amount is too large.';
		expect(validateNewAccount('assets', { ...EMPTY_ACCOUNT_FIELDS, name: 'House', balance: raw })).toEqual({
			ok: false,
			errors: { balance: tooLarge },
		});
		expect(validateNewAccount('debt', { name: 'Card', balance: '5', minimumPayment: raw, interestRate: '' })).toEqual({
			ok: false,
			errors: { minimumPayment: tooLarge },
		});
	});
});

describe('accountEditFields', () => {
	it('pre-fills an edit the way the old app did', () => {
		expect(accountEditFields(debt)).toEqual({ name: 'Loan', balance: '20000.00', minimumPayment: '200.00', interestRate: '6.50' });
		expect(accountEditFields({ ...debt, balance: -500, minimumPayment: null, interestRate: null })).toEqual({
			name: 'Loan',
			balance: '-5.00',
			minimumPayment: '',
			interestRate: '',
		});
		expect(accountEditFields({ ...debt, balance: 150050, interestRate: 0 }).balance).toBe('1500.50');
		expect(accountEditFields({ ...debt, interestRate: 0 }).interestRate).toBe('0.00');
	});
});

describe('validateAccountEdit', () => {
	it('updates name and balance', () => {
		const r = validateAccountEdit(asset, { ...EMPTY_ACCOUNT_FIELDS, name: 'New Name', balance: '2000.00' });
		expect(r).toEqual({ ok: true, values: { name: 'New Name', balance: 200000 } });
	});
	it('rejects an empty name', () => {
		const r = validateAccountEdit(asset, { ...EMPTY_ACCOUNT_FIELDS, name: '', balance: '2000.00' });
		expect(r).toEqual({ ok: false, errors: { name: 'Enter a name.' } });
	});
	it('rejects a zero balance', () => {
		const r = validateAccountEdit(asset, { ...EMPTY_ACCOUNT_FIELDS, name: 'x', balance: '0' });
		expect(r.ok).toBe(false);
	});
	it('neither checks nor returns the emergency fund name', () => {
		const r = validateAccountEdit(fund, { ...EMPTY_ACCOUNT_FIELDS, name: '', balance: '5000.00' });
		expect(r).toEqual({ ok: true, values: { balance: 500000 } });
		const renamed = validateAccountEdit(fund, { ...EMPTY_ACCOUNT_FIELDS, name: 'Renamed', balance: '5000.00' });
		expect(renamed).toEqual({ ok: true, values: { balance: 500000 } });
	});
	it('edits debt fields, and clears them when blank', () => {
		const r = validateAccountEdit(debt, { name: 'Loan', balance: '20000.00', minimumPayment: '250.00', interestRate: '5.25' });
		expect(r).toEqual({ ok: true, values: { name: 'Loan', balance: 2000000, minimumPayment: 25000, interestRate: 5.25 } });
		const cleared = validateAccountEdit(debt, { name: 'Loan', balance: '20000.00', minimumPayment: '', interestRate: '' });
		expect(cleared).toEqual({ ok: true, values: { name: 'Loan', balance: 2000000, minimumPayment: null, interestRate: null } });
	});
	it('validates debt fields on edit', () => {
		const r = validateAccountEdit(debt, { name: 'Loan', balance: '1', minimumPayment: '', interestRate: '101' });
		expect(r).toEqual({ ok: false, errors: { interestRate: 'Use a rate from 0 to 100.' } });
	});
});
