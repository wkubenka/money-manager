export type SpendingCategory = 'fixed_costs' | 'investments' | 'savings' | 'guilt_free' | 'ignored';

/** Display order of the four categories shown on a plan. */
export const SPENDING_CASES = ['fixed_costs', 'investments', 'savings', 'guilt_free'] as const;

/** Categories that take items (guilt-free is whatever is left). */
export const PLANNED_CATEGORIES = ['fixed_costs', 'investments', 'savings'] as const;

export const CATEGORY: Record<
	SpendingCategory,
	{ label: string; idealRange: [number, number] | null; idealLabel: string; color: string }
> = {
	fixed_costs: { label: 'Fixed Costs', idealRange: [50, 60], idealLabel: '50–60%', color: '#6da6d8' },
	investments: { label: 'Investments', idealRange: [10, 10], idealLabel: '10%', color: '#4ebb78' },
	savings: { label: 'Savings', idealRange: [5, 10], idealLabel: '5–10%', color: '#c8a96e' },
	guilt_free: { label: 'Guilt-Free', idealRange: [20, 35], idealLabel: '20–35%', color: '#c084fc' },
	ignored: { label: 'Ignored', idealRange: null, idealLabel: '', color: '#9aad9e' }
};

/** Bounds are inclusive. Fixed costs have no lower bound; investments and savings have no upper bound when guilt-free is healthy. */
export function isWithinIdeal(
	category: SpendingCategory,
	percent: number,
	guiltFreeIsHealthy = false
): boolean {
	const range = CATEGORY[category].idealRange;
	if (range === null) return false;
	const [min, max] = range;
	if (category === 'fixed_costs') return percent <= max;
	if (guiltFreeIsHealthy && (category === 'investments' || category === 'savings')) {
		return percent >= min;
	}
	return percent >= min && percent <= max;
}
