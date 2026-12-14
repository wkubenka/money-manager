import type { Db } from '../db/types';
import { monthBounds, monthYearLabel, type Ymd } from '../format/dates';
import { SPENDING_CASES, type SpendingCategory } from '../spending/category';
import { toExpense, type Expense, type ExpenseRow } from './expenses';

export type SpendingCase = (typeof SPENDING_CASES)[number];

export type ExpenseTab =
	| { kind: 'all' }
	| { kind: 'account'; id: number }
	| { kind: 'uncategorized' }
	| { kind: 'category'; category: SpendingCategory };

export const PAGE_SIZE = 25;

export interface MonthHistory {
	month: string;
	label: string;
	total: number;
	categories: Partial<Record<SpendingCase, number>>;
}

export interface ExpenseTotals {
	monthTotal: number;
	categoryTotals: Record<SpendingCase, number>;
	history: MonthHistory[];
}

/** An ` AND ...` clause (with its parameters) that narrows expenses to the tab. */
function tabFilter(tab: ExpenseTab): { sql: string; params: (string | number)[] } {
	switch (tab.kind) {
		case 'all':
			return { sql: '', params: [] };
		case 'account':
			return { sql: ' AND expense_account_id = ?', params: [tab.id] };
		case 'uncategorized':
			return { sql: ' AND category IS NULL', params: [] };
		case 'category':
			return { sql: ' AND category = ?', params: [tab.category] };
	}
}

export async function listExpenses(
	db: Db,
	tab: ExpenseTab,
	limit: number
): Promise<{ expenses: Expense[]; hasMore: boolean }> {
	const filter = tabFilter(tab);
	const rows = await db.select<ExpenseRow>(
		`SELECT * FROM expenses WHERE 1 = 1${filter.sql} ORDER BY date DESC, id DESC LIMIT ?`,
		[...filter.params, limit + 1]
	);
	return { expenses: rows.slice(0, limit).map(toExpense), hasMore: rows.length > limit };
}

export async function uncategorizedCount(db: Db): Promise<number> {
	const rows = await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM expenses WHERE category IS NULL');
	return rows[0].n;
}

export async function expenseTotals(db: Db, tab: ExpenseTab, today: Ymd): Promise<ExpenseTotals> {
	const { first, last } = monthBounds(today);
	const filter = tabFilter(tab);

	const [monthRow] = await db.select<{ total: number | null }>(
		`SELECT SUM(amount) AS total FROM expenses
		WHERE date >= ? AND date <= ? AND category != 'ignored'${filter.sql}`,
		[first, last, ...filter.params]
	);

	const categoryTotals = { fixed_costs: 0, investments: 0, savings: 0, guilt_free: 0 } as Record<SpendingCase, number>;
	for (const category of SPENDING_CASES) {
		const [row] = await db.select<{ total: number | null }>(
			`SELECT SUM(amount) AS total FROM expenses
			WHERE date >= ? AND date <= ? AND category = ?${filter.sql}`,
			[first, last, category, ...filter.params]
		);
		categoryTotals[category] = row.total ?? 0;
	}

	const historyRows = await db.select<{ month: string; category: SpendingCase; total: number }>(
		`SELECT substr(date, 1, 7) AS month, category, SUM(amount) AS total FROM expenses
		WHERE date < ? AND category != 'ignored'${filter.sql}
		GROUP BY month, category ORDER BY month DESC`,
		[first, ...filter.params]
	);
	const byMonth = new Map<string, MonthHistory>();
	for (const row of historyRows) {
		let entry = byMonth.get(row.month);
		if (!entry) {
			entry = { month: row.month, label: monthYearLabel(row.month), total: 0, categories: {} };
			byMonth.set(row.month, entry);
		}
		// The month's total is every non-ignored row; only the per-case entries are kept when above 0.
		entry.total += row.total;
		if ((SPENDING_CASES as readonly string[]).includes(row.category) && row.total > 0) {
			entry.categories[row.category] = row.total;
		}
	}

	return {
		monthTotal: monthRow.total ?? 0,
		categoryTotals,
		history: [...byMonth.values()]
	};
}
