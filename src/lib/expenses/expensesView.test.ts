import { describe, expect, it } from 'vitest';
import type { SpendingCategory } from '../spending/category';
import {
	avatarLetter,
	dayLabel,
	deleteAccountText,
	importButtonText,
	importCountsText,
	needsCategorizingText,
	recurringTotalText,
	resolveTab,
	sameTab,
	skippedAtImportText,
	tabItems,
	unreadableDatesText
} from './expensesView';

const accounts = [
	{ id: 2, name: 'Checking' },
	{ id: 5, name: 'Card' }
];

describe('tabItems', () => {
	it('tab items in order with the Uncategorized count', () => {
		const items = tabItems(accounts, 3, { kind: 'account', id: 5 });
		expect(items.map((i) => i.label)).toEqual(['All', 'Checking', 'Card', 'Uncategorized (3)']);
		expect(items.map((i) => i.selected)).toEqual([false, false, true, false]);
		expect(items.map((i) => i.warm)).toEqual([false, false, false, true]);
		expect(items[1].tab).toEqual({ kind: 'account', id: 2 });
		expect(items[3].tab).toEqual({ kind: 'uncategorized' });
		expect(new Set(items.map((i) => i.key)).size).toBe(4);
	});

	it('selects All and Uncategorized', () => {
		expect(tabItems(accounts, 1, { kind: 'all' })[0].selected).toBe(true);
		expect(tabItems(accounts, 1, { kind: 'uncategorized' })[3].selected).toBe(true);
	});

	it('no Uncategorized tab at 0', () => {
		expect(tabItems(accounts, 0, { kind: 'all' }).map((i) => i.label)).toEqual(['All', 'Checking', 'Card']);
	});

	it('a category tab shows a label', () => {
		const items = tabItems(accounts, 0, { kind: 'category', category: 'guilt_free' });
		expect(items.at(-1)).toMatchObject({ label: 'Guilt-Free', tab: null, selected: true, warm: false });
		expect(items.slice(0, -1).some((i) => i.selected)).toBe(false);
	});
});

describe('resolveTab and sameTab', () => {
	it('keeps a present account and falls back to All for a missing one', () => {
		expect(resolveTab({ kind: 'account', id: 2 }, accounts)).toEqual({ kind: 'account', id: 2 });
		expect(resolveTab({ kind: 'account', id: 9 }, accounts)).toEqual({ kind: 'all' });
		expect(resolveTab({ kind: 'uncategorized' }, accounts)).toEqual({ kind: 'uncategorized' });
	});

	it('compares tabs by value', () => {
		expect(sameTab({ kind: 'account', id: 1 }, { kind: 'account', id: 1 })).toBe(true);
		expect(sameTab({ kind: 'account', id: 1 }, { kind: 'account', id: 2 })).toBe(false);
		expect(sameTab({ kind: 'all' }, { kind: 'uncategorized' })).toBe(false);
		expect(sameTab({ kind: 'category', category: 'savings' }, { kind: 'category', category: 'savings' })).toBe(true);
		expect(sameTab({ kind: 'category', category: 'savings' }, { kind: 'category', category: 'guilt_free' })).toBe(false);
	});
});

describe('text helpers', () => {
	it('count nouns agree at 1 and 2', () => {
		expect(needsCategorizingText(1)).toBe('1 expense needs categorizing');
		expect(needsCategorizingText(2)).toBe('2 expenses need categorizing');
		expect(importCountsText(1, 2)).toBe('1 matched, 2 new transactions found.');
		expect(importCountsText(2, 1)).toBe('2 matched, 1 new transaction found.');
		expect(importCountsText(0, 1)).toBe('1 new transaction found.');
		expect(importCountsText(0, 3)).toBe('3 new transactions found.');
		expect(importCountsText(1, 0)).toBe('1 matched transaction found.');
		expect(importCountsText(3, 0)).toBe('3 matched transactions found.');
		expect(importButtonText(1)).toBe('Import 1 expense');
		expect(importButtonText(2)).toBe('Import 2 expenses');
		expect(unreadableDatesText(1)).toBe("1 row was skipped because its date couldn't be read.");
		expect(unreadableDatesText(4)).toBe("4 rows were skipped because their dates couldn't be read.");
		expect(skippedAtImportText(1)).toBe(
			'1 row changed on another Mac while you reviewed, so it was skipped. Import the file again to check it.'
		);
		expect(skippedAtImportText(2)).toBe(
			'2 rows changed on another Mac while you reviewed, so they were skipped. Import the file again to check them.'
		);
	});
});

describe('avatarLetter', () => {
	it('uppercases the first character', () => {
		expect(avatarLetter('starbucks')).toBe('S');
		expect(avatarLetter('école')).toBe('É');
		expect(avatarLetter('🍕 Pizza')).toBe('🍕');
	});
	it("gives '?' for empty and '0'", () => {
		expect(avatarLetter('0')).toBe('?');
		expect(avatarLetter('')).toBe('?');
	});
});

describe('recurring expenses', () => {
	it('day labels', () => {
		expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(dayLabel).join(' ')).toBe(
			'1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 31st'
		);
	});

	it('the monthly total leaves out Ignored', () => {
		const item = (amount: number, category: SpendingCategory) => ({ id: 1, accountId: 1, merchant: 'M', day: 1, amount, category });
		expect(recurringTotalText([])).toBe('$0.00 a month');
		expect(
			recurringTotalText([
				item(220000, 'fixed_costs'),
				item(6500, 'fixed_costs'),
				item(5000, 'guilt_free'),
				item(9900, 'ignored')
			])
		).toBe('$2,315.00 a month');
	});

	it('deleting an account says its recurring expenses go too', () => {
		expect(deleteAccountText(0)).toBe('This action cannot be undone.');
		expect(deleteAccountText(1)).toBe('Its recurring expense is deleted too. This action cannot be undone.');
		expect(deleteAccountText(3)).toBe('Its 3 recurring expenses are deleted too. This action cannot be undone.');
	});
});
