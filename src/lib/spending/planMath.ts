import { isWithinIdeal, SPENDING_CASES, type SpendingCategory } from './category';

export interface PlanFigures {
	monthlyIncome: number;
	fixedCostsMiscPercent: number;
	items: { category: string; amount: number }[];
}

export interface CategorySummary {
	category: (typeof SPENDING_CASES)[number];
	total: number;
	percent: number;
	healthy: boolean;
}

function itemsTotal(p: PlanFigures, category?: string): number {
	let sum = 0;
	for (const item of p.items) if (category === undefined || item.category === category) sum += item.amount;
	return sum;
}

/** Fixed-costs buffer, rounded half away from zero using integer arithmetic. */
export function fixedCostsMiscellaneous(p: PlanFigures): number {
	if (p.fixedCostsMiscPercent === 0) return 0;
	const n = itemsTotal(p, 'fixed_costs') * p.fixedCostsMiscPercent;
	if (n === 0) return 0;
	const q = Math.floor((2 * Math.abs(n) + 100) / 200);
	return n < 0 ? -q : q;
}

export function plannedTotal(p: PlanFigures): number {
	return itemsTotal(p) + fixedCostsMiscellaneous(p);
}

export function categoryTotal(p: PlanFigures, c: SpendingCategory): number {
	if (c === 'guilt_free') return p.monthlyIncome - plannedTotal(p);
	if (c === 'fixed_costs') return itemsTotal(p, c) + fixedCostsMiscellaneous(p);
	return itemsTotal(p, c);
}

/** Percent of take-home income to one decimal, half away from zero. */
export function categoryPercent(p: PlanFigures, c: SpendingCategory): number {
	const income = p.monthlyIncome;
	if (income === 0) return 0;
	const total = categoryTotal(p, c);
	const q = Math.floor((2 * Math.abs(total) * 1000 + income) / (2 * income));
	const percent = (total < 0 ? -q : q) / 10;
	return percent === 0 ? 0 : percent;
}

export function summarize(p: PlanFigures): CategorySummary[] {
	const gfHealthy = isWithinIdeal('guilt_free', categoryPercent(p, 'guilt_free'));
	return SPENDING_CASES.map((category) => {
		const percent = categoryPercent(p, category);
		return {
			category,
			total: categoryTotal(p, category),
			percent,
			healthy: isWithinIdeal(category, percent, gfHealthy)
		};
	});
}
