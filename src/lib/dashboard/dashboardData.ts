import type { Db } from '../db/types';
import { monthBounds, type Ymd } from '../format/dates';
import { toAccount, type Account, type AccountRow } from '../netWorth/accounts';
import { getProfile, type Profile } from '../profile/profile';
import type { SpendingCategory } from '../spending/category';
import { listPlans, type Plan } from '../spending/plans';

export interface RecentExpense {
	id: number;
	merchant: string;
	amount: number;
	category: SpendingCategory | null;
	date: Ymd;
}

export interface DashboardData {
	/** In id order. */
	accounts: Account[];
	/** The lowest-id plan marked current, with its items. */
	currentPlan: Plan | null;
	anyPlan: boolean;
	profile: Profile;
	/** This calendar month's categorized expenses, summed by category (`ignored` included). */
	monthTotals: Partial<Record<SpendingCategory, number>>;
	/** All time. */
	uncategorizedCount: number;
	recentExpenses: RecentExpense[];
}

export async function loadDashboard(db: Db, today: Ymd): Promise<DashboardData> {
	const accountRows = await db.select<AccountRow>(
		`SELECT id, category, name, balance, sort_order, is_emergency_fund, minimum_payment, interest_rate
		FROM net_worth_accounts ORDER BY id`
	);
	const accounts: Account[] = accountRows.map(toAccount);

	const profile = await getProfile(db);
	const plans = await listPlans(db);

	const { first, last } = monthBounds(today);
	const totals = await db.select<{ category: SpendingCategory; total: number }>(
		`SELECT category, SUM(amount) AS total FROM expenses
		WHERE category IS NOT NULL AND date >= ? AND date <= ? GROUP BY category`,
		[first, last]
	);
	const monthTotals: Partial<Record<SpendingCategory, number>> = {};
	for (const row of totals) monthTotals[row.category] = row.total;

	const counted = await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM expenses WHERE category IS NULL');
	const recentExpenses = await db.select<RecentExpense>(
		'SELECT id, merchant, amount, category, date FROM expenses ORDER BY date DESC, id DESC LIMIT 6'
	);

	return {
		accounts,
		currentPlan: plans.find((p) => p.isCurrent) ?? null,
		anyPlan: plans.length > 0,
		profile,
		monthTotals,
		uncategorizedCount: counted[0]?.n ?? 0,
		recentExpenses
	};
}
