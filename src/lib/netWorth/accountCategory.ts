export type AccountCategory = 'assets' | 'investments' | 'savings' | 'debt';

/** Display order. */
export const ACCOUNT_CATEGORIES: readonly AccountCategory[] = [
	'assets',
	'investments',
	'savings',
	'debt'
];

export const ACCOUNT_CATEGORY: Record<
	AccountCategory,
	{ label: string; description: string; color: string }
> = {
	assets: { label: 'Assets', description: 'Things you own', color: '#6da6d8' },
	investments: { label: 'Investments', description: 'Money working for you', color: '#4ebb78' },
	savings: { label: 'Savings', description: 'Cash reserves', color: '#c8a96e' },
	debt: { label: 'Debt', description: 'What you owe', color: '#e07070' }
};

/** Whether the category is subtracted from net worth. */
export function isDeducted(c: AccountCategory): boolean {
	return c === 'debt';
}
