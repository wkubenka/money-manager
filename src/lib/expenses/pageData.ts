import type { Db } from '../db/types';
import type { Ymd } from '../format/dates';
import { listExpenseAccounts, type ExpenseAccount } from './expenseAccounts';
import { expenseTotals, listExpenses, uncategorizedCount, type ExpenseTab, type ExpenseTotals } from './expenseList';
import type { Expense } from './expenses';
import { resolveTab } from './expensesView';
import { listRecurring, type RecurringExpense } from './recurring';

export interface ExpensesPageData {
	accounts: ExpenseAccount[];
	/** The tab actually shown: a tab for a deleted account becomes All. */
	tab: ExpenseTab;
	expenses: Expense[];
	hasMore: boolean;
	uncategorizedCount: number;
	totals: ExpenseTotals;
	/** The shown account's; empty on the other tabs. */
	recurring: RecurringExpense[];
}

export async function loadExpensesPage(db: Db, tab: ExpenseTab, limit: number, today: Ymd): Promise<ExpensesPageData> {
	const accounts = await listExpenseAccounts(db);
	const shown = resolveTab(tab, accounts);
	const { expenses, hasMore } = await listExpenses(db, shown, limit);
	return {
		accounts,
		tab: shown,
		expenses,
		hasMore,
		uncategorizedCount: await uncategorizedCount(db),
		totals: await expenseTotals(db, shown, today),
		recurring: shown.kind === 'account' ? await listRecurring(db, shown.id) : []
	};
}
