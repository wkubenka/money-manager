import { describe, expect, it } from 'vitest';
import golden from '../testing/fixtures/net-worth-dashboard.golden.json';
import { calculatePayoff } from '../debt/payoff';
import { monthYearAfter } from '../format/dates';
import type { Account } from '../netWorth/accounts';
import { categoryTotals, netWorthOf, netWorthText } from '../netWorth/netWorthMath';
import type { Profile } from '../profile/profile';
import type { SpendingCategory } from '../spending/category';
import type { Plan, PlanItem } from '../spending/plans';
import {
	debtFreeView,
	emergencyFundView,
	pillText,
	planCardRows,
	planIncomeText,
	recentExpenseRows,
	retirementView,
	runwayText,
	uncategorizedNudge
} from './dashboardView';

const TODAY = '2026-12-11';

let nextId = 1;
const item = (category: SpendingCategory, amount: number, name = 'Item'): PlanItem => ({
	id: nextId++,
	category,
	name,
	amount,
	sortOrder: 0
});
const makePlan = (over: Partial<Plan> = {}): Plan => ({
	id: 7,
	name: 'My Active Plan',
	monthlyIncome: 500000,
	grossMonthlyIncome: 700000,
	preTaxInvestments: 0,
	fixedCostsMiscPercent: 0,
	isCurrent: true,
	items: [],
	...over
});
const account = (over: Partial<Account> = {}): Account => ({
	id: nextId++,
	category: 'savings',
	name: 'Acct',
	balance: 0,
	sortOrder: 0,
	isEmergencyFund: false,
	minimumPayment: null,
	interestRate: null,
	...over
});
const profile = (over: Partial<Profile> = {}): Profile => ({
	dateOfBirth: null,
	retirementAge: 65,
	expectedReturn: 7,
	withdrawalRate: 4,
	emergencyFundMonths: 6,
	...over
});

describe('hero (tests 2, 3)', () => {
	it('shows $300,000 for assets 50,000,000 and debt 20,000,000 cents', () => {
		const totals = categoryTotals([
			account({ category: 'assets', balance: 50000000 }),
			account({ category: 'debt', balance: 20000000 })
		]);
		expect(netWorthText(netWorthOf(totals))).toBe('$300,000');
	});
	it('shows $0 with no accounts', () => {
		expect(netWorthText(netWorthOf(categoryTotals([])))).toBe('$0');
	});
});

describe('nudge', () => {
	it('is singular for 1 and plural otherwise', () => {
		expect(uncategorizedNudge(1)).toBe('1 expense needs categorizing →');
		expect(uncategorizedNudge(5)).toBe('5 expenses need categorizing →');
		expect(uncategorizedNudge(1234)).toBe('1234 expenses need categorizing →');
	});
	it('is hidden at 0', () => {
		expect(uncategorizedNudge(0)).toBeNull();
	});
});

describe('plan card (tests 5, 8, 9, 10, 37, 38, 39)', () => {
	it('shows the four categories in order with labels (test 5)', () => {
		const plan = makePlan({ items: [item('fixed_costs', 250000)] });
		const rows = planCardRows(plan, {});
		expect(rows.map((r) => r.label)).toEqual(['Fixed Costs', 'Investments', 'Savings', 'Guilt-Free']);
		expect(planIncomeText(plan)).toBe('$5,000');
	});

	it('shows negative guilt-free in red (test 8)', () => {
		const plan = makePlan({
			items: [item('fixed_costs', 300000), item('investments', 150000), item('savings', 100000)]
		});
		const gf = planCardRows(plan, {})[3];
		expect(gf.label).toBe('Guilt-Free');
		expect(gf.pillText).toBe('-10%');
		expect(gf.pillRed).toBe(true);
		expect(gf.detail).toEqual({ kind: 'total', totalText: '−$500', negative: true });
		expect(gf.barPercent).toBe(0);
		expect(gf.barRed).toBe(false);
	});

	it('renders zero income with 0% pills and finite bars (test 9)', () => {
		const plan = makePlan({ monthlyIncome: 0, items: [item('fixed_costs', 100000)] });
		const rows = planCardRows(plan, {});
		for (const r of rows) {
			expect(r.pillText).toBe('0%');
			expect(Number.isFinite(r.barPercent)).toBe(true);
		}
		expect(rows[0].detail).toEqual({
			kind: 'spent',
			spentText: '$0 / $1,000',
			remainingText: '$1,000 left',
			over: false
		});
		expect(rows[3].detail).toEqual({ kind: 'total', totalText: '−$1,000', negative: true });
	});

	it('rounds percentages (test 10)', () => {
		const plan = makePlan({
			monthlyIncome: 300000,
			fixedCostsMiscPercent: 15,
			items: [item('fixed_costs', 100000)]
		});
		expect(planCardRows(plan, {})[0].pillText).toBe('38%');
	});

	it('shows spent versus planned (test 37)', () => {
		const plan = makePlan({ items: [item('fixed_costs', 250000)] });
		const row = planCardRows(plan, { fixed_costs: 100000 })[0];
		expect(row.detail).toEqual({
			kind: 'spent',
			spentText: '$1,000 / $2,500',
			remainingText: '$1,500 left',
			over: false
		});
		expect(row.barPercent).toBe(40);
		expect(row.barRed).toBe(false);
		expect(row.pillRed).toBe(false);
	});

	it('shows over spending (test 38)', () => {
		const plan = makePlan({ items: [item('fixed_costs', 100000)] });
		const row = planCardRows(plan, { fixed_costs: 150000 })[0];
		expect(row.detail).toEqual({
			kind: 'spent',
			spentText: '$1,500 / $1,000',
			remainingText: '−$500 over',
			over: true
		});
		expect(row.barPercent).toBe(100);
		expect(row.barRed).toBe(true);
		expect(row.pillRed).toBe(true);
	});

	it('shows nothing spent for an empty month (test 39)', () => {
		const plan = makePlan({ items: [item('fixed_costs', 250000)] });
		const row = planCardRows(plan, {})[0];
		expect(row.detail).toMatchObject({ spentText: '$0 / $2,500', remainingText: '$2,500 left' });
		expect(row.barPercent).toBe(0);
	});

	it('equality is left, not over', () => {
		const plan = makePlan({ items: [item('fixed_costs', 100000)] });
		const row = planCardRows(plan, { fixed_costs: 100000 })[0];
		expect(row.detail).toMatchObject({ remainingText: '$0 left', over: false });
	});

	it('a zero total shows only the total and a plan-percent bar', () => {
		const plan = makePlan({ items: [item('fixed_costs', 250000)] });
		const row = planCardRows(plan, { investments: 5000 })[1];
		expect(row.detail).toEqual({ kind: 'total', totalText: '$0', negative: false });
		expect(row.barPercent).toBe(0);
	});

	it('keeps the minus sign on a negative total that rounds to $0', () => {
		const plan = makePlan({ items: [item('fixed_costs', 500040)] });
		const gf = planCardRows(plan, {})[3];
		expect(gf.detail).toEqual({ kind: 'total', totalText: '−$0', negative: true });
	});

	it('prints -0% for a tiny negative percent, not red', () => {
		const plan = makePlan({
			items: [item('fixed_costs', 300000), item('investments', 100000), item('savings', 100200)]
		});
		const gf = planCardRows(plan, {})[3];
		expect(gf.pillText).toBe('-0%');
		expect(gf.pillRed).toBe(false);
	});

	it('ignored spending is never shown', () => {
		const plan = makePlan();
		const rows = planCardRows(plan, { ignored: 99999 });
		expect(rows.map((r) => r.category)).not.toContain('ignored');
	});
});

describe('pill and runway formatters', () => {
	it('rounds the plan percent pill like PHP', () => {
		for (const c of golden.pill) expect(pillText(c.percent)).toBe(`${c.out}%`);
	});
	it('runway text matches PHP', () => {
		for (const c of golden.runway)
			expect(runwayText(c.balance, c.fixedCosts)).toBe(`${c.out} months fixed costs`);
	});
});

describe('emergency fund (tests 13-19, 22)', () => {
	const flagged = (balance: number, over: Partial<Account> = {}) =>
		account({ isEmergencyFund: true, name: 'Emergency Fund', balance, ...over });

	it('3.0 months and a half-full bar (test 13)', () => {
		const plan = makePlan({ items: [item('fixed_costs', 500000)] });
		const v = emergencyFundView([flagged(1500000)], plan, 6);
		expect(v).toEqual({
			balanceText: '$15,000',
			runwayText: '3.0 months fixed costs',
			runwayRed: false,
			barPercent: 50
		});
	});

	it('hides the runway when the plan has no fixed costs (test 14)', () => {
		const v = emergencyFundView([flagged(1500000)], makePlan(), 6);
		expect(v).toEqual({ balanceText: '$15,000', runwayText: null, runwayRed: false, barPercent: null });
	});

	it('counts only the flagged account (test 15)', () => {
		const accounts = [flagged(1500000), account({ balance: 500000 })];
		expect(emergencyFundView(accounts, null, 6).balanceText).toBe('$15,000');
	});

	it('0.6 months is red (test 16)', () => {
		const plan = makePlan({ items: [item('fixed_costs', 500000)] });
		const v = emergencyFundView([flagged(300000)], plan, 6);
		expect(v.runwayText).toBe('0.6 months fixed costs');
		expect(v.runwayRed).toBe(true);
	});

	it('uses one decimal when small (test 17)', () => {
		const plan = makePlan({ items: [item('fixed_costs', 540000)] });
		expect(emergencyFundView([flagged(230000)], plan, 6).runwayText).toBe('0.4 months fixed costs');
	});

	it('hides the runway with no current plan (test 18)', () => {
		const v = emergencyFundView([flagged(1000000)], null, 6);
		expect(v.runwayText).toBeNull();
		expect(v.balanceText).toBe('$10,000');
	});

	it('includes the fixed-costs misc buffer (test 19)', () => {
		const plan = makePlan({ fixedCostsMiscPercent: 10, items: [item('fixed_costs', 500000)] });
		expect(emergencyFundView([flagged(1100000)], plan, 6).runwayText).toBe('2.0 months fixed costs');
	});

	it('honors a custom goal (test 22)', () => {
		const plan = makePlan({ items: [item('fixed_costs', 200000)] });
		const v = emergencyFundView([flagged(600000)], plan, 3);
		expect(v.runwayText).toBe('3.0 months fixed costs');
		expect(v.barPercent).toBe(100);
	});

	it('shows $0 with no flagged account', () => {
		const v = emergencyFundView([account({ balance: 900 })], null, 6);
		expect(v.balanceText).toBe('$0');
	});

	it('the runway is red below half the goal', () => {
		const plan = makePlan({ items: [item('fixed_costs', 500000)] });
		const accounts = [flagged(1500000)];
		expect(emergencyFundView(accounts, plan, 6).runwayRed).toBe(false);
		expect(emergencyFundView(accounts, plan, 7).runwayRed).toBe(true);
	});
});

describe('retirement (tests 33, 34, 36)', () => {
	const bornThirtyYearsAgo = '1996-12-11';

	it('shows the known projection (test 33)', () => {
		const plan = makePlan({ preTaxInvestments: 50000, items: [item('investments', 50000)] });
		const v = retirementView(profile({ dateOfBirth: bornThirtyYearsAgo }), 5000000, plan, TODAY);
		expect(v).toEqual({
			editorShown: false,
			card: {
				kind: 'projection',
				projectedText: '$2,245,243',
				ageText: 'at age 65',
				safeText: '~$7,484/mo safe'
			}
		});
	});

	it('prompts and shows the editor without a birthday (test 34)', () => {
		expect(retirementView(profile(), 0, null, TODAY)).toEqual({
			editorShown: true,
			card: { kind: 'prompt', text: 'Set your birthday and retirement age below.', href: null }
		});
	});

	it('includes pre-tax investments (test 36)', () => {
		const plan = makePlan({ preTaxInvestments: 100000, items: [item('investments', 50000)] });
		const v = retirementView(
			profile({ dateOfBirth: bornThirtyYearsAgo, expectedReturn: 0, withdrawalRate: 4 }),
			0,
			plan,
			TODAY
		);
		expect(v.card).toMatchObject({ kind: 'projection', projectedText: '$630,000' });
	});

	it('hides the safe text when the withdrawal rate is 0', () => {
		const v = retirementView(
			profile({ dateOfBirth: bornThirtyYearsAgo, withdrawalRate: 0 }),
			100000,
			null,
			TODAY
		);
		expect(v.card).toMatchObject({ kind: 'projection', safeText: null });
	});

	it('hides the editor once a birthday is saved, and points at Net Worth when nothing projects (#14)', () => {
		const onNetWorth = {
			kind: 'prompt',
			text: 'Set your birthday and retirement age on the Net Worth page.',
			href: '/net-worth'
		};
		// Past the retirement age, no retirement age, and under 1.
		for (const over of [
			{ dateOfBirth: '1950-01-01', retirementAge: 40 },
			{ dateOfBirth: bornThirtyYearsAgo, retirementAge: null },
			{ dateOfBirth: '2026-06-01' }
		]) {
			expect(retirementView(profile(over), 0, null, TODAY), JSON.stringify(over)).toEqual({
				editorShown: false,
				card: onNetWorth
			});
		}
	});

	it('keeps the editor up, and points at it, while focus is in it or it shows an error', () => {
		const pastRetirement = profile({ dateOfBirth: '1950-01-01', retirementAge: 40 });
		const below = { kind: 'prompt', text: 'Set your birthday and retirement age below.', href: null };
		expect(retirementView(pastRetirement, 0, null, TODAY, { focusInside: true, showingErrors: false })).toEqual({
			editorShown: true,
			card: below
		});
		expect(retirementView(pastRetirement, 0, null, TODAY, { focusInside: false, showingErrors: true })).toEqual({
			editorShown: true,
			card: below
		});
	});

	it('keeps the editor up while focus is in it after the birthday saves and projects', () => {
		const v = retirementView(profile({ dateOfBirth: bornThirtyYearsAgo }), 0, null, TODAY, {
			focusInside: true,
			showingErrors: false
		});
		expect(v.editorShown).toBe(true);
		expect(v.card.kind).toBe('projection');
	});
});

describe('debt free card (tests 49, 50, 51)', () => {
	const card = (over: Partial<Account> = {}) =>
		account({
			category: 'debt',
			name: 'Credit Card',
			balance: 500000,
			minimumPayment: 15000,
			interestRate: 20,
			...over
		});
	const debtPlan = (amount = 50000) =>
		makePlan({ items: [item('fixed_costs', amount, 'Debt Payments')] });

	it('shows the payoff date and remaining (test 49)', () => {
		const result = calculatePayoff([{ balance: 500000, interestRate: 20, minimumPayment: 15000 }], 50000);
		const v = debtFreeView([card()], debtPlan(), TODAY);
		expect(v).toEqual({
			kind: 'payoff',
			remainingText: '$5,000 remaining',
			dateText: monthYearAfter(TODAY, result!.monthsToPayoff)
		});
		expect(result!.monthsToPayoff).toBeGreaterThan(0);
	});

	it('is hidden with no debts (test 50)', () => {
		expect(debtFreeView([account({ category: 'savings', balance: 5 })], debtPlan(), TODAY)).toBeNull();
	});

	it('asks for a Debt Payments item (test 51)', () => {
		const plan = makePlan({ id: 12, items: [item('fixed_costs', 100000, 'Rent')] });
		const loan = card({ name: 'Student Loan', balance: 2000000, minimumPayment: 20000, interestRate: 6.5 });
		expect(debtFreeView([loan], plan, TODAY)).toEqual({
			kind: 'needsItem',
			href: '/spending-plans/12/edit'
		});
	});

	it('asks for an item with a zero amount, or no current plan', () => {
		expect(debtFreeView([card()], debtPlan(0), TODAY)).toEqual({
			kind: 'needsItem',
			href: '/spending-plans/7/edit'
		});
		expect(debtFreeView([card()], null, TODAY)).toEqual({ kind: 'needsItem', href: '/spending-plans' });
	});

	it('ignores a Debt Payments item outside Fixed Costs', () => {
		const plan = makePlan({ items: [item('savings', 50000, 'Debt Payments')] });
		expect(debtFreeView([card()], plan, TODAY)).toEqual({
			kind: 'needsItem',
			href: '/spending-plans/7/edit'
		});
	});

	it('debts lacking APR or minimum are not eligible', () => {
		expect(debtFreeView([card({ interestRate: null })], debtPlan(), TODAY)).toBeNull();
		expect(debtFreeView([card({ minimumPayment: null })], debtPlan(), TODAY)).toBeNull();
		expect(debtFreeView([card({ balance: 0 })], debtPlan(), TODAY)).toBeNull();
	});

	it('a 0% APR with a 0 minimum is eligible', () => {
		const v = debtFreeView([card({ interestRate: 0, minimumPayment: 0, balance: 100000 })], debtPlan(), TODAY);
		expect(v).toEqual({
			kind: 'payoff',
			remainingText: '$1,000 remaining',
			dateText: monthYearAfter(TODAY, 2)
		});
	});

	it('a debt never paid off shows a date 30 years out', () => {
		// 24% on $100,000 accrues $2,000 a month; a $100 payment never covers it.
		const loan = card({ balance: 10000000, interestRate: 24, minimumPayment: 10000 });
		const v = debtFreeView([loan], debtPlan(10000), TODAY);
		expect(v).toMatchObject({ kind: 'payoff', dateText: 'Dec 2056' });
	});

	it('total remaining counts eligible debts only', () => {
		const ineligible = card({ name: 'Mystery', balance: 900000, interestRate: null });
		const v = debtFreeView([card(), ineligible], debtPlan(), TODAY);
		expect(v).toMatchObject({ kind: 'payoff', remainingText: '$5,000 remaining' });
	});
});

describe('dashboard tolerates imported oddities', () => {
	it('uses the lower-id flagged account, whatever its category', () => {
		const a = account({ id: 3, isEmergencyFund: true, category: 'assets', balance: 111100 });
		const b = account({ id: 9, isEmergencyFund: true, category: 'savings', balance: 999900 });
		expect(emergencyFundView([a, b], null, 6).balanceText).toBe('$1,111');
	});

	it('a negative emergency fund shows $-500 with an empty bar', () => {
		const plan = makePlan({ items: [item('fixed_costs', 500000)] });
		const v = emergencyFundView([account({ isEmergencyFund: true, balance: -50000 })], plan, 6);
		expect(v.balanceText).toBe('$-500');
		expect(v.barPercent).toBe(0);
		expect(v.runwayRed).toBe(true);
	});

	it('a plan with income 0 gives 0% pills and no NaN anywhere', () => {
		const plan = makePlan({ monthlyIncome: 0 });
		const rows = planCardRows(plan, {});
		expect(rows.map((r) => r.pillText)).toEqual(['0%', '0%', '0%', '0%']);
		expect(JSON.stringify(rows)).not.toContain('NaN');
		expect(JSON.stringify(rows)).not.toContain('null');
	});
});

describe('recent expenses (test 42 and 43)', () => {
	it('formats amount, date and initial', () => {
		const rows = recentExpenseRows([
			{ id: 1, merchant: 'ñandu', amount: 123456, category: 'fixed_costs', date: '2026-12-03' },
			{ id: 2, merchant: '', amount: 5, category: null, date: '2025-01-09' },
			{ id: 3, merchant: 'Cafe', amount: 100, category: 'ignored', date: '2026-12-02' }
		]);
		expect(rows[0]).toEqual({
			id: 1,
			initial: 'Ñ',
			merchant: 'ñandu',
			dateText: 'Dec 3',
			amountText: '$1,234.56',
			color: '#6da6d8'
		});
		expect(rows[1]).toMatchObject({ initial: '', dateText: 'Jan 9', amountText: '$0.05', color: null });
		expect(rows[2].initial).toBe('C');
		expect(rows[2].color).toBe('#9aad9e');
	});

	it('an expense category the app does not know, from a file written elsewhere, gets no color instead of a crash', () => {
		const rows = recentExpenseRows([
			{ id: 1, merchant: 'Shop', amount: 100, category: 'groceries' as never, date: '2026-12-03' }
		]);
		expect(rows[0]).toMatchObject({ initial: 'S', merchant: 'Shop', color: null });
	});

	it('takes the first code point, not the first UTF-16 unit', () => {
		const rows = recentExpenseRows([
			{ id: 1, merchant: '😀 Joy', amount: 1, category: null, date: '2026-12-03' }
		]);
		expect(rows[0].initial).toBe('😀');
	});
});
