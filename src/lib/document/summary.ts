import type { Db } from '../db/types';

export interface DocumentSummary {
  spendingPlans: number;
  spendingPlanItems: number;
  netWorthAccounts: number;
  richLifeVisions: number;
  expenseAccounts: number;
  expenses: number;
  debtScenarios: number;
}

/** Row counts shown on the File page. */
export async function documentSummary(db: Db): Promise<DocumentSummary> {
  const rows = await db.select<Record<keyof DocumentSummary, number>>(
    `SELECT
       (SELECT COUNT(*) FROM spending_plans) AS spendingPlans,
       (SELECT COUNT(*) FROM spending_plan_items) AS spendingPlanItems,
       (SELECT COUNT(*) FROM net_worth_accounts) AS netWorthAccounts,
       (SELECT COUNT(*) FROM rich_life_visions) AS richLifeVisions,
       (SELECT COUNT(*) FROM expense_accounts) AS expenseAccounts,
       (SELECT COUNT(*) FROM expenses) AS expenses,
       (SELECT COUNT(*) FROM debt_scenarios) AS debtScenarios`
  );
  const r = rows[0];
  return {
    spendingPlans: Number(r.spendingPlans),
    spendingPlanItems: Number(r.spendingPlanItems),
    netWorthAccounts: Number(r.netWorthAccounts),
    richLifeVisions: Number(r.richLifeVisions),
    expenseAccounts: Number(r.expenseAccounts),
    expenses: Number(r.expenses),
    debtScenarios: Number(r.debtScenarios),
  };
}
