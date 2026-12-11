import { ageOn, type Ymd } from '../format/dates';
import { intRound, numberFormat, toScale } from '../format/phpMath';
import type { Plan } from '../spending/plans';
import { categoryTotal } from '../spending/planMath';
import type { Profile } from './profile';

/** The old `(float)` of a `decimal:1` cast; a missing rate counts as 0. */
export function assumedRate(stored: number | null): number {
	return stored === null ? 0 : Number(toScale(stored, 1));
}

/** `rtrim(rtrim(number_format($rate, 1), '0'), '.')`: 7 is `7`, 7.5 is `7.5`, 10 is `10`. */
export function percentLabel(rate: number): string {
	return numberFormat(rate, 1).replace(/0+$/, '').replace(/\.+$/, '');
}

/** The current plan's Investments total plus its pre-tax investments, in cents. */
export function monthlyContribution(plan: Plan | null): number {
	return plan ? categoryTotal(plan, 'investments') + plan.preTaxInvestments : 0;
}

/** PHP `(int) round($x)`: huge floats come back from `round` unrounded, and the cast then truncates them. */
const castRound = (x: number): number => Math.trunc(intRound(x));

/** The reference projection, with its float operation order kept as written. */
export function projectRetirement(i: {
	investedCents: number;
	monthlyContributionCents: number;
	months: number;
	expectedReturn: number;
}): number {
	const monthlyRate = Math.pow(1 + i.expectedReturn / 100, 1 / 12) - 1;
	if (monthlyRate > 0) {
		const growthFactor = Math.pow(1 + monthlyRate, i.months);
		return castRound(
			i.investedCents * growthFactor + (i.monthlyContributionCents * (growthFactor - 1)) / monthlyRate
		);
	}
	return i.investedCents + i.monthlyContributionCents * i.months;
}

/** What the projected pot pays each month; 0 when the withdrawal rate is 0. */
export function safeMonthlyCents(projectedCents: number, withdrawalRate: number): number {
	return withdrawalRate ? castRound((projectedCents * (withdrawalRate / 100)) / 12) : 0;
}

export interface NetWorthProjection {
	currentAge: number;
	yearsToRetirement: number;
	investedToday: number;
	monthlyContribution: number;
	projectedCents: number;
	safeMonthlyCents: number;
}

export function netWorthProjection(
	p: Profile,
	investedCents: number,
	plan: Plan | null,
	today: Ymd
): NetWorthProjection | null {
	if (!p.dateOfBirth || !p.retirementAge) return null;
	const currentAge = ageOn(p.dateOfBirth, today);
	if (p.retirementAge <= currentAge) return null;

	const contribution = monthlyContribution(plan);
	const yearsToRetirement = p.retirementAge - currentAge;
	const projectedCents = projectRetirement({
		investedCents,
		monthlyContributionCents: contribution,
		months: yearsToRetirement * 12,
		expectedReturn: assumedRate(p.expectedReturn)
	});
	return {
		currentAge,
		yearsToRetirement,
		investedToday: investedCents,
		monthlyContribution: contribution,
		projectedCents,
		safeMonthlyCents: safeMonthlyCents(projectedCents, assumedRate(p.withdrawalRate))
	};
}

/** The Dashboard's "Est. at Retirement": an age of 0 can't project, and a 0 projection or rate gives no withdrawal. */
export function dashboardProjection(
	p: Profile,
	investedCents: number,
	plan: Plan | null,
	today: Ymd
): { projectedCents: number; monthlyWithdrawal: number | null; retirementAge: number } | null {
	if (!p.dateOfBirth || !p.retirementAge) return null;
	const currentAge = ageOn(p.dateOfBirth, today);
	if (!currentAge || p.retirementAge <= currentAge) return null;

	const projectedCents = projectRetirement({
		investedCents,
		monthlyContributionCents: monthlyContribution(plan),
		months: (p.retirementAge - currentAge) * 12,
		expectedReturn: assumedRate(p.expectedReturn)
	});
	const withdrawalRate = assumedRate(p.withdrawalRate);
	return {
		projectedCents,
		monthlyWithdrawal:
			projectedCents && withdrawalRate ? safeMonthlyCents(projectedCents, withdrawalRate) : null,
		retirementAge: p.retirementAge
	};
}
