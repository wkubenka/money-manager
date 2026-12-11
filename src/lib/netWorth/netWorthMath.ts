import { formatCents, rawDollars } from '../format/money';
import { toScale } from '../format/phpMath';
import {
	ACCOUNT_CATEGORIES,
	ACCOUNT_CATEGORY,
	isDeducted,
	type AccountCategory
} from './accountCategory';

export type CategoryTotals = Record<AccountCategory, number>;

export function categoryTotals(
	accounts: { category: AccountCategory; balance: number }[]
): CategoryTotals {
	const totals: CategoryTotals = { assets: 0, investments: 0, savings: 0, debt: 0 };
	for (const a of accounts) totals[a.category] += a.balance;
	return totals;
}

export function netWorthOf(totals: CategoryTotals): number {
	let net = 0;
	for (const c of ACCOUNT_CATEGORIES) net += isDeducted(c) ? -totals[c] : totals[c];
	return net === 0 ? 0 : net;
}

/** Absolute values over the sum of absolute values; nonzero only, in display order. */
export function barSegments(
	totals: CategoryTotals
): { category: AccountCategory; percent: number }[] {
	const sumAbs = ACCOUNT_CATEGORIES.reduce((s, c) => s + Math.abs(totals[c]), 0);
	if (sumAbs === 0) return [];
	return ACCOUNT_CATEGORIES.filter((c) => totals[c] !== 0).map((category) => ({
		category,
		percent: (Math.abs(totals[category]) / sumAbs) * 100
	}));
}

/** Whole dollars with an ASCII `-` before the `$` for negatives. */
export function netWorthText(cents: number): string {
	const body = '$' + formatCents(Math.abs(cents));
	return cents < 0 ? '-' + body : body;
}

export function categoryTotalText(category: AccountCategory, total: number): string {
	if (category === 'debt' && total > 0) return '−$' + formatCents(total);
	return rawDollars(total);
}

export function legend(
	totals: CategoryTotals,
	page: 'netWorth' | 'dashboard'
): { category: AccountCategory; label: string; color: string; amountText: string; red: boolean }[] {
	return ACCOUNT_CATEGORIES.map((category) => ({
		category,
		label: ACCOUNT_CATEGORY[category].label,
		color: ACCOUNT_CATEGORY[category].color,
		// Legend amounts never carry a minus sign, Debt included (reference §6 item 14c).
		amountText: rawDollars(totals[category]),
		red: category === 'debt' && (page === 'dashboard' || totals.debt > 0)
	}));
}

export function debtMetaText(a: {
	minimumPayment: number | null;
	interestRate: number | null;
}): string | null {
	const parts: string[] = [];
	if (a.interestRate !== null) parts.push(toScale(a.interestRate, 2) + '% APR');
	if (a.minimumPayment !== null && a.minimumPayment !== 0) {
		parts.push('$' + formatCents(a.minimumPayment) + '/mo min');
	}
	return parts.length > 0 ? parts.join(' · ') : null;
}
