// Every string, flag and number the Dashboard cards show (reference §3.2 to §3.6). Components hold no rules.

import { calculatePayoff } from '../debt/payoff';
import { monthDayLabel, monthYearAfter, type Ymd } from '../format/dates';
import { formatCents, rawDollars } from '../format/money';
import { floatToString, numberFormat, phpRound } from '../format/phpMath';
import type { Account } from '../netWorth/accounts';
import type { Profile } from '../profile/profile';
import { dashboardProjection } from '../profile/retirement';
import { CATEGORY, SPENDING_CASES, type SpendingCategory } from '../spending/category';
import { categoryPercent, categoryTotal } from '../spending/planMath';
import type { Plan } from '../spending/plans';
import { shown } from '../ui/focusLatch';
import type { RecentExpense } from './dashboardData';

export function uncategorizedNudge(count: number): string | null {
	if (count <= 0) return null;
	return count === 1 ? '1 expense needs categorizing →' : `${count} expenses need categorizing →`;
}

/** `round($percent)%`, printed like PHP: a value between -0.5 and 0 prints `-0%`. */
export function pillText(planPercent: number): string {
	return `${floatToString(phpRound(planPercent))}%`;
}

/** `number_format(balance / fixedCosts, 1) months fixed costs`. */
export function runwayText(balance: number, fixedCosts: number): string {
	return `${numberFormat(balance / fixedCosts, 1)} months fixed costs`;
}

export interface PlanCardRow {
	category: SpendingCategory;
	label: string;
	color: string;
	pillText: string;
	pillRed: boolean;
	detail:
		| { kind: 'spent'; spentText: string; remainingText: string; over: boolean }
		| { kind: 'total'; totalText: string; negative: boolean };
	barPercent: number;
	barRed: boolean;
}

export function planCardRows(
	plan: Plan,
	monthTotals: Partial<Record<SpendingCategory, number>>
): PlanCardRow[] {
	return SPENDING_CASES.map((category) => {
		const total = categoryTotal(plan, category);
		// categoryPercent normalizes -0 to 0; PHP's round() keeps it, so the pill prints `-0%`.
		const rawPercent = categoryPercent(plan, category);
		const planPercent =
			rawPercent === 0 && plan.monthlyIncome !== 0 && total / plan.monthlyIncome < 0 ? -0 : rawPercent;
		const spent = monthTotals[category] ?? 0;
		const remaining = total - spent;
		const over = total > 0 && spent > total;
		const barPercent =
			total > 0 ? Math.min((spent / total) * 100, 100) : Math.min(Math.max(planPercent, 0), 100);
		return {
			category,
			label: CATEGORY[category].label,
			color: CATEGORY[category].color,
			pillText: pillText(planPercent),
			pillRed: over || planPercent < 0,
			detail:
				total > 0
					? {
							kind: 'spent',
							spentText: `${rawDollars(spent)} / ${rawDollars(total)}`,
							remainingText: `${over ? '−' : ''}$${formatCents(Math.abs(remaining))} ${over ? 'over' : 'left'}`,
							over
						}
					: { kind: 'total', totalText: `${total < 0 ? '−' : ''}$${formatCents(Math.abs(total))}`, negative: total < 0 },
			barPercent: Math.max(barPercent, 0),
			barRed: over
		};
	});
}

export function planIncomeText(plan: Plan): string {
	return rawDollars(plan.monthlyIncome);
}

/** The lowest-id flagged account, in any category. */
export function emergencyFundView(
	accounts: Account[],
	plan: Plan | null,
	goalMonths: number
): { balanceText: string; runwayText: string | null; runwayRed: boolean; barPercent: number | null } {
	const fund = accounts.find((a) => a.isEmergencyFund);
	const balance = fund?.balance ?? 0;
	const fixedCosts = plan ? categoryTotal(plan, 'fixed_costs') : 0;
	if (fixedCosts <= 0) {
		return { balanceText: rawDollars(balance), runwayText: null, runwayRed: false, barPercent: null };
	}
	return {
		balanceText: rawDollars(balance),
		runwayText: runwayText(balance, fixedCosts),
		runwayRed: balance / fixedCosts < goalMonths / 2,
		barPercent: Math.max(0, Math.min(100, (balance / (fixedCosts * goalMonths)) * 100))
	};
}

export function debtFreeView(
	accounts: Account[],
	plan: Plan | null,
	today: Ymd
):
	| null
	| { kind: 'needsItem'; href: string }
	| { kind: 'payoff'; remainingText: string; dateText: string } {
	const eligible = accounts.filter(
		(a) => a.category === 'debt' && a.balance > 0 && a.minimumPayment !== null && a.interestRate !== null
	);
	if (eligible.length === 0) return null;

	const item = plan?.items.find((i) => i.category === 'fixed_costs' && i.name === 'Debt Payments');
	const monthlyPayment = item?.amount ?? 0;
	if (monthlyPayment <= 0) {
		return { kind: 'needsItem', href: plan ? `/spending-plans/${plan.id}/edit` : '/spending-plans' };
	}

	const result = calculatePayoff(
		eligible.map((a) => ({
			balance: a.balance,
			interestRate: a.interestRate as number,
			minimumPayment: a.minimumPayment as number
		})),
		monthlyPayment
	);
	if (!result) return null;

	const totalDebt = eligible.reduce((sum, a) => sum + a.balance, 0);
	return {
		kind: 'payoff',
		remainingText: `${rawDollars(totalDebt)} remaining`,
		dateText: monthYearAfter(today, result.monthsToPayoff)
	};
}

/**
 * The rules show the editor only without a birthday. It also stays up while focus is in it (after the birthday saves
 * and the rules hide it) and while a field shows an error. When retirement can't project, the prompt points at the
 * editor while it shows, and otherwise at Net Worth, where the settings always are.
 */
export function retirementView(
	profile: Profile,
	investedCents: number,
	plan: Plan | null,
	today: Ymd,
	editor: { focusInside: boolean; showingErrors: boolean } = { focusInside: false, showingErrors: false }
): {
	editorShown: boolean;
	card:
		| { kind: 'projection'; projectedText: string; ageText: string; safeText: string | null }
		| { kind: 'prompt'; text: string; href: string | null };
} {
	const editorShown = shown(!profile.dateOfBirth, editor.focusInside, editor.showingErrors);
	const projection = dashboardProjection(profile, investedCents, plan, today);
	if (!projection) {
		return {
			editorShown,
			card: editorShown
				? { kind: 'prompt', text: 'Set your birthday and retirement age below.', href: null }
				: {
						kind: 'prompt',
						text: 'Set your birthday and retirement age on the Net Worth page.',
						href: '/net-worth'
					}
		};
	}
	return {
		editorShown,
		card: {
			kind: 'projection',
			projectedText: rawDollars(projection.projectedCents),
			ageText: `at age ${projection.retirementAge}`,
			safeText: projection.monthlyWithdrawal
				? `~${rawDollars(projection.monthlyWithdrawal)}/mo safe`
				: null
		}
	};
}

export function recentExpenseRows(expenses: RecentExpense[]): {
	id: number;
	initial: string;
	merchant: string;
	dateText: string;
	amountText: string;
	color: string | null;
}[] {
	return expenses.map((e) => ({
		id: e.id,
		initial: [...e.merchant][0]?.toUpperCase() ?? '',
		merchant: e.merchant,
		dateText: monthDayLabel(e.date),
		amountText: rawDollars(e.amount, 2),
		// A file written elsewhere can hold a category the app doesn't know: no color rather than a broken Dashboard.
		color: e.category ? (CATEGORY[e.category]?.color ?? null) : null
	}));
}
