import type { Db, Statement } from '../db/types';

/** "ASTU" */
export const APPLICATION_ID = 0x41535455;

const TS = 'created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP';
const ID = 'id INTEGER PRIMARY KEY AUTOINCREMENT';

/** Ordered migration steps; index 0 produces schema version 1. */
export const MIGRATIONS: Statement[][] = [
  [
    `CREATE TABLE profile (${ID},
      date_of_birth TEXT,
      retirement_age INTEGER DEFAULT 65,
      expected_return REAL DEFAULT 7,
      withdrawal_rate REAL DEFAULT 4,
      emergency_fund_months INTEGER NOT NULL DEFAULT 6,
      ${TS})`,
    `CREATE TABLE spending_plans (${ID},
      name TEXT NOT NULL,
      monthly_income INTEGER NOT NULL,
      gross_monthly_income INTEGER NOT NULL DEFAULT 0,
      pre_tax_investments INTEGER NOT NULL DEFAULT 0,
      is_current INTEGER NOT NULL DEFAULT 0,
      fixed_costs_misc_percent INTEGER NOT NULL DEFAULT 15,
      ${TS})`,
    `CREATE TABLE spending_plan_items (${ID},
      spending_plan_id INTEGER NOT NULL REFERENCES spending_plans(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      amount INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      ${TS})`,
    'CREATE INDEX spending_plan_items_spending_plan_id_index ON spending_plan_items(spending_plan_id)',
    `CREATE TABLE net_worth_accounts (${ID},
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      balance INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_emergency_fund INTEGER NOT NULL DEFAULT 0,
      minimum_payment INTEGER,
      interest_rate REAL,
      ${TS})`,
    `CREATE TABLE rich_life_vision_categories (${ID},
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      ${TS})`,
    `CREATE TABLE rich_life_visions (${ID},
      rich_life_vision_category_id INTEGER REFERENCES rich_life_vision_categories(id) ON DELETE SET NULL,
      text TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      ${TS})`,
    `CREATE TABLE expense_accounts (${ID},
      name TEXT NOT NULL,
      ${TS})`,
    `CREATE TABLE expenses (${ID},
      expense_account_id INTEGER NOT NULL REFERENCES expense_accounts(id) ON DELETE CASCADE,
      merchant TEXT NOT NULL,
      amount INTEGER NOT NULL,
      category TEXT,
      date TEXT NOT NULL,
      is_imported INTEGER NOT NULL DEFAULT 0,
      reference_number TEXT,
      ${TS})`,
    'CREATE INDEX expenses_expense_account_id_index ON expenses(expense_account_id)',
    'CREATE INDEX expenses_expense_account_id_reference_number_index ON expenses(expense_account_id, reference_number)',
    `CREATE TABLE windfall_plan (${ID},
      savings_percent INTEGER NOT NULL DEFAULT 30,
      investments_percent INTEGER NOT NULL DEFAULT 50,
      guilt_free_percent INTEGER NOT NULL DEFAULT 10,
      debt_percent INTEGER NOT NULL DEFAULT 10,
      ${TS})`,
    `CREATE TABLE debt_scenarios (${ID},
      name TEXT NOT NULL,
      strategy TEXT NOT NULL DEFAULT 'avalanche',
      extra_payment_cents INTEGER NOT NULL DEFAULT 0,
      lump_sum_cents INTEGER NOT NULL DEFAULT 0,
      lump_sum_month INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      ${TS})`,
    `CREATE TABLE document_meta (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      save_counter INTEGER NOT NULL DEFAULT 0,
      last_saved_by TEXT,
      last_saved_at TEXT)`,
    'INSERT INTO profile DEFAULT VALUES',
    'INSERT INTO windfall_plan DEFAULT VALUES',
    'INSERT INTO document_meta (id) VALUES (1)'
  ].map((sql) => ({ sql })),
  [
    `CREATE TABLE recurring_expenses (${ID},
      expense_account_id INTEGER NOT NULL REFERENCES expense_accounts(id) ON DELETE CASCADE,
      merchant TEXT NOT NULL,
      amount INTEGER NOT NULL,
      category TEXT NOT NULL,
      day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
      next_due_month TEXT NOT NULL,
      last_added_month TEXT,
      ${TS})`,
    'CREATE INDEX recurring_expenses_expense_account_id_index ON recurring_expenses(expense_account_id)'
  ].map((sql) => ({ sql }))
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/** Applies every missing step; each step and its user_version bump commit together. */
export async function migrate(db: Db): Promise<void> {
  const rows = await db.select<{ user_version: number }>('PRAGMA user_version');
  const current = rows[0]?.user_version ?? 0;
  for (let version = current + 1; version <= MIGRATIONS.length; version++) {
    // Pragmas cannot take bound parameters; `version` is an integer we control.
    await db.transaction([...MIGRATIONS[version - 1], { sql: `PRAGMA user_version = ${version}` }]);
  }
  await db.execute(`PRAGMA application_id = ${APPLICATION_ID}`);
}
