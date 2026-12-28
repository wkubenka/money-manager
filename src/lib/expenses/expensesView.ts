import { rawDollars } from '../format/money';
import { CATEGORY } from '../spending/category';
import type { ExpenseAccount } from './expenseAccounts';
import type { ExpenseTab } from './expenseList';
import type { RecurringExpense } from './recurring';

export interface TabItem {
	key: string;
	label: string;
	/** The tab a click shows; null for the category label, which is not clickable. */
	tab: ExpenseTab | null;
	selected: boolean;
	warm: boolean;
}

export function sameTab(a: ExpenseTab, b: ExpenseTab): boolean {
	if (a.kind === 'account') return b.kind === 'account' && a.id === b.id;
	if (a.kind === 'category') return b.kind === 'category' && a.category === b.category;
	return a.kind === b.kind;
}

/** A tab for an account that no longer exists shows All. */
export function resolveTab(tab: ExpenseTab, accounts: ExpenseAccount[]): ExpenseTab {
	if (tab.kind === 'account' && !accounts.some((a) => a.id === tab.id)) return { kind: 'all' };
	return tab;
}

export function tabItems(accounts: ExpenseAccount[], uncategorizedCount: number, tab: ExpenseTab): TabItem[] {
	const items: TabItem[] = [{ key: 'all', label: 'All', tab: { kind: 'all' }, selected: tab.kind === 'all', warm: false }];
	for (const account of accounts) {
		items.push({
			key: `account-${account.id}`,
			label: account.name,
			tab: { kind: 'account', id: account.id },
			selected: tab.kind === 'account' && tab.id === account.id,
			warm: false
		});
	}
	if (uncategorizedCount > 0) {
		items.push({
			key: 'uncategorized',
			label: `Uncategorized (${uncategorizedCount})`,
			tab: { kind: 'uncategorized' },
			selected: tab.kind === 'uncategorized',
			warm: true
		});
	}
	if (tab.kind === 'category') {
		items.push({ key: 'category', label: CATEGORY[tab.category].label, tab: null, selected: true, warm: false });
	}
	return items;
}

export function needsCategorizingText(n: number): string {
	return n === 1 ? '1 expense needs categorizing' : `${n} expenses need categorizing`;
}

/** The first character, uppercased; an empty merchant and '0' (falsy in the old app) give '?'. */
export function avatarLetter(merchant: string): string {
	const first = [...merchant][0];
	if (!first || first === '0') return '?';
	return first.toUpperCase();
}

const noun = (n: number) => (n === 1 ? 'transaction' : 'transactions');

export function importCountsText(matches: number, news: number): string {
	if (matches > 0 && news > 0) return `${matches} matched, ${news} new ${noun(news)} found.`;
	if (matches > 0) return `${matches} matched ${noun(matches)} found.`;
	return `${news} new ${noun(news)} found.`;
}

export function importButtonText(selected: number): string {
	return `Import ${selected} ${selected === 1 ? 'expense' : 'expenses'}`;
}

export function unreadableDatesText(n: number): string {
	return n === 1
		? "1 row was skipped because its date couldn't be read."
		: `${n} rows were skipped because their dates couldn't be read.`;
}

export function skippedAtImportText(n: number): string {
	return n === 1
		? '1 row changed on another Mac while you reviewed, so it was skipped. Import the file again to check it.'
		: `${n} rows changed on another Mac while you reviewed, so they were skipped. Import the file again to check them.`;
}

/** A day of the month: `1st`, `22nd`, `31st`. */
export function dayLabel(day: number): string {
	const teen = day >= 11 && day <= 13;
	return `${day}${teen ? 'th' : (['th', 'st', 'nd', 'rd'][day % 10] ?? 'th')}`;
}

/** Ignored items are left out, as they are from month totals. */
export function recurringTotalText(items: RecurringExpense[]): string {
	const cents = items.reduce((sum, item) => (item.category === 'ignored' ? sum : sum + item.amount), 0);
	return `${rawDollars(cents, 2)} a month`;
}

/** What else goes when an account with this many recurring expenses is deleted. */
export function deleteAccountText(recurring: number): string {
	const undo = 'This action cannot be undone.';
	if (recurring === 0) return undo;
	if (recurring === 1) return `Its recurring expense is deleted too. ${undo}`;
	return `Its ${recurring} recurring expenses are deleted too. ${undo}`;
}
