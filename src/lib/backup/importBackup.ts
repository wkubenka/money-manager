import type { Db, SqlValue, Statement } from '../db/types';
import { applyInvariants } from '../document/invariants';
import type { Backup } from './schema';

const stmt = (sql: string, params: SqlValue[] = []): Statement => ({ sql, params });

/**
 * Fills a migrated, empty document from a validated backup in one transaction, then applies the invariants.
 */
export async function importBackup(db: Db, backup: Backup): Promise<void> {
  const p = backup.profile;
  const w = backup.windfall_plan;
  const s: Statement[] = [
    // Null stays null, as in the old app: a field the user never filled in isn't given a default here.
    stmt(
      `UPDATE profile SET date_of_birth = ?, retirement_age = ?, expected_return = ?, withdrawal_rate = ?,
         emergency_fund_months = ?`,
      [
        p.date_of_birth ?? null,
        p.retirement_age ?? null,
        p.expected_return ?? null,
        p.withdrawal_rate ?? null,
        p.emergency_fund_months,
      ]
    ),
    stmt(
      'UPDATE windfall_plan SET savings_percent = ?, investments_percent = ?, guilt_free_percent = ?, debt_percent = ?',
      [w.savings_percent, w.investments_percent, w.guilt_free_percent, w.debt_percent]
    ),
  ];

  // Each parent is inserted just before its children, so its id is the table's current maximum.
  for (const plan of backup.spending_plans) {
    s.push(
      stmt(
        `INSERT INTO spending_plans (name, monthly_income, gross_monthly_income, pre_tax_investments, is_current,
           fixed_costs_misc_percent) VALUES (?, ?, ?, ?, ?, ?)`,
        [
          plan.name,
          plan.monthly_income,
          plan.gross_monthly_income ?? 0,
          plan.pre_tax_investments ?? 0,
          plan.is_current ?? 0,
          plan.fixed_costs_misc_percent ?? 15,
        ]
      )
    );
    for (const item of plan.items) {
      s.push(
        stmt(
          `INSERT INTO spending_plan_items (spending_plan_id, category, name, amount, sort_order)
           VALUES ((SELECT MAX(id) FROM spending_plans), ?, ?, ?, ?)`,
          [item.category, item.name, item.amount, item.sort_order]
        )
      );
    }
  }

  for (const a of backup.net_worth_accounts) {
    s.push(
      stmt(
        `INSERT INTO net_worth_accounts (category, name, balance, sort_order, is_emergency_fund, minimum_payment,
           interest_rate) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [a.category, a.name, a.balance, a.sort_order, a.is_emergency_fund ?? 0, a.minimum_payment ?? null, a.interest_rate ?? null]
      )
    );
  }

  for (const c of backup.rich_life_vision_categories ?? []) {
    s.push(stmt('INSERT INTO rich_life_vision_categories (name, sort_order) VALUES (?, ?)', [c.name, c.sort_order]));
  }
  for (const v of backup.rich_life_visions) {
    s.push(
      stmt(
        `INSERT INTO rich_life_visions (rich_life_vision_category_id, text, sort_order)
         VALUES ((SELECT id FROM rich_life_vision_categories WHERE name = ? ORDER BY id LIMIT 1), ?, ?)`,
        [v.category_name ?? null, v.text, v.sort_order]
      )
    );
  }

  for (const account of backup.expense_accounts) {
    s.push(stmt('INSERT INTO expense_accounts (name) VALUES (?)', [account.name]));
    for (const e of account.expenses) {
      s.push(
        stmt(
          `INSERT INTO expenses (expense_account_id, merchant, amount, category, date, is_imported, reference_number)
           VALUES ((SELECT MAX(id) FROM expense_accounts), ?, ?, ?, ?, ?, ?)`,
          [e.merchant, e.amount, e.category ?? null, e.date, e.is_imported ?? 0, e.reference_number ?? null]
        )
      );
    }
  }

  for (const d of backup.debt_scenarios) {
    s.push(
      stmt(
        `INSERT INTO debt_scenarios (name, strategy, extra_payment_cents, lump_sum_cents, lump_sum_month, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [d.name, d.strategy, d.extra_payment_cents, d.lump_sum_cents, d.lump_sum_month, d.sort_order]
      )
    );
  }

  await db.transaction(s);
  await applyInvariants(db);
}
