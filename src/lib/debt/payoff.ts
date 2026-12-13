// Port of the old app's DebtPayoffCalculator (a float simulation). Step order, float operation order
// and rounding points mirror the PHP exactly; do not simplify. The caller computes the payoff date.

import { intRound } from '$lib/format/phpMath';

export const MAX_MONTHS = 360;

export interface PayoffDebt {
	name?: string;
	balance: number;
	interestRate: number;
	minimumPayment: number;
}

export interface PayoffMonth {
	month: number;
	balances: Map<string, number>;
	interest: number;
}

export interface PayoffResult {
	monthsToPayoff: number;
	totalInterestPaid: number;
	timeline: PayoffMonth[];
	payoffOrder: { name: string; paidOffMonth: number }[];
}

interface Working {
	name: string;
	balance: number;
	interestRate: number;
	minimumPayment: number;
	monthlyRate: number;
}

/** PHP's `<=>` on numbers. */
const cmp = (a: number, b: number): number => (a < b ? -1 : a > b ? 1 : 0);

export function calculatePayoff(
	debts: PayoffDebt[],
	totalMonthlyPayment: number,
	strategy: string = 'avalanche',
	lumpSum: number = 0,
	lumpSumMonth: number = 1
): PayoffResult | null {
	if (debts.length === 0 || totalMonthlyPayment <= 0) {
		return null;
	}

	// Build working array with strategy-based sorting
	const working: Working[] = debts
		.map((debt) => ({
			name: debt.name ?? 'Debt',
			balance: debt.balance,
			interestRate: debt.interestRate,
			minimumPayment: Math.trunc(debt.minimumPayment),
			monthlyRate: debt.interestRate / 100 / 12
		}))
		.sort((a, b) =>
			strategy === 'snowball'
				? cmp(a.balance, b.balance) || cmp(b.interestRate, a.interestRate)
				: cmp(b.interestRate, a.interestRate) || cmp(a.balance, b.balance)
		);

	let totalInterestPaid = 0;
	let months = 0;
	const timeline: PayoffMonth[] = [];
	const payoffOrder: { name: string; paidOffMonth: number }[] = [];
	const paidOff = new Set<string>();

	while (months < MAX_MONTHS) {
		// Check if all debts are paid off
		let totalRemaining = 0;
		for (const debt of working) totalRemaining += debt.balance;
		if (totalRemaining <= 0) {
			break;
		}

		months++;

		// Step 1: Accrue interest on each debt
		for (const debt of working) {
			if (debt.balance <= 0) {
				continue;
			}

			const interest = debt.balance * debt.monthlyRate;
			debt.balance += interest;
			totalInterestPaid += interest;
		}

		// Step 2: Apply lump sum in the specified month
		if (lumpSum > 0 && months === lumpSumMonth) {
			let remainingLumpSum = lumpSum;
			for (const debt of working) {
				if (debt.balance <= 0 || remainingLumpSum <= 0) {
					continue;
				}

				const extraPayment = Math.min(remainingLumpSum, debt.balance);
				debt.balance -= extraPayment;
				remainingLumpSum -= extraPayment;
			}
		}

		// Step 3: Calculate surplus (total monthly payment minus the active minimums)
		let activeMinimums = 0;
		for (const debt of working) {
			if (debt.balance <= 0) {
				continue;
			}

			activeMinimums += debt.minimumPayment;
		}

		let surplus = Math.max(0, totalMonthlyPayment - activeMinimums);

		// Step 4: Apply minimum payments
		for (const debt of working) {
			if (debt.balance <= 0) {
				continue;
			}

			const payment = Math.min(debt.minimumPayment, debt.balance);
			debt.balance -= payment;
		}

		// Step 5: Apply surplus to target debt (first in sorted order)
		for (const debt of working) {
			if (debt.balance <= 0 || surplus <= 0) {
				continue;
			}

			const extraPayment = Math.min(surplus, debt.balance);
			debt.balance -= extraPayment;
			surplus -= extraPayment;
		}

		// Step 6: Record timeline data
		const monthBalances = new Map<string, number>();
		for (const debt of working) {
			monthBalances.set(debt.name, Math.max(0, intRound(debt.balance)));
		}

		for (const debt of working) {
			if (debt.balance <= 0 && !paidOff.has(debt.name)) {
				paidOff.add(debt.name);
				payoffOrder.push({ name: debt.name, paidOffMonth: months });
			}
		}

		timeline.push({
			month: months,
			balances: monthBalances,
			interest: intRound(totalInterestPaid)
		});
	}

	return {
		monthsToPayoff: months,
		totalInterestPaid: intRound(totalInterestPaid),
		timeline,
		payoffOrder
	};
}
