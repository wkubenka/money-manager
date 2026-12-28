import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SqlValue } from '../db/types';
import { NodeDbDriver } from '../testing/nodeDriver';
import { APPLICATION_ID, SCHEMA_VERSION, migrate } from './schema';

/**
 * Upgrades a version-1 file that holds data. The other schema tests build empty databases, so they can't see a step
 * that loses rows. The file stays at version 1 as steps are added.
 */
// Beside this file, whatever the working directory. (Vite rewrites `new URL('./…', import.meta.url)` as an asset.)
const V1 = path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema-snapshots', 'v1.sql');

/** With the rows a new file starts with (profile, windfall_plan, document_meta), at least one row in every table. */
const ROWS = `
  UPDATE profile SET date_of_birth = '1990-05-01', retirement_age = 60, expected_return = 6.5;
  UPDATE document_meta SET save_counter = 12, last_saved_by = 'Studio', last_saved_at = '2026-12-01T10:00:00.000Z';
  INSERT INTO spending_plans (name, monthly_income, is_current) VALUES ('Now', 500000, 1);
  INSERT INTO spending_plan_items (spending_plan_id, category, name, amount, sort_order)
    VALUES (1, 'fixed_costs', 'Rent', 220000, 0), (1, 'savings', 'Vacations', 20000, 1);
  INSERT INTO net_worth_accounts (category, name, balance, is_emergency_fund, minimum_payment, interest_rate)
    VALUES ('savings', 'Emergency Fund', 900000, 1, NULL, NULL), ('debt', 'Car', 450000, 0, 25000, 4.9);
  INSERT INTO rich_life_vision_categories (name) VALUES ('Travel'), ('Home');
  INSERT INTO rich_life_visions (rich_life_vision_category_id, text) VALUES (1, 'Japan'), (2, 'A garden');
  INSERT INTO expense_accounts (name) VALUES ('Checking');
  INSERT INTO expenses (expense_account_id, merchant, amount, category, date, is_imported, reference_number)
    VALUES (1, 'Rent', 220000, 'fixed_costs', '2026-12-01', 0, NULL), (1, 'Shop', 4250, NULL, '2026-12-02', 1, 'ref-1');
  INSERT INTO debt_scenarios (name, extra_payment_cents) VALUES ('Faster', 10000);
`;

let dir: string;
let file: string;
let db: NodeDbDriver;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astute-upgrade-'));
  file = path.join(dir, 'v1.astute');
  const v1 = new Database(file);
  try {
    v1.exec(fs.readFileSync(V1, 'utf8'));
    v1.exec(ROWS);
    v1.pragma(`application_id = ${APPLICATION_ID}`);
    v1.pragma('user_version = 1');
  } finally {
    v1.close();
  }
  db = new NodeDbDriver();
  await db.open(file, { readOnly: false });
});

afterEach(async () => {
  await db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function tableNames(): Promise<string[]> {
  const rows = await db.select<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  return rows.map((r) => r.name);
}

async function rowsOf(tables: string[]): Promise<Record<string, Record<string, SqlValue>[]>> {
  const rows: Record<string, Record<string, SqlValue>[]> = {};
  for (const table of tables) rows[table] = await db.select(`SELECT * FROM ${table} ORDER BY id`);
  return rows;
}

const count = async (table: string) =>
  (await db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0].n;

describe('upgrading a version-1 file with data', () => {
  it('every row survives an upgrade from version 1', async () => {
    const tables = await tableNames();
    const before = await rowsOf(tables);
    for (const table of tables) expect(before[table].length, `${table} has no row to lose`).toBeGreaterThan(0);

    await migrate(db);

    expect((await db.inspect(file)).userVersion).toBe(SCHEMA_VERSION);
    // A step that changes a table on purpose must say here what its rows become.
    expect(await rowsOf(tables)).toEqual(before);
  });

  // Why the test above reads every table: foreign keys are on and can't be turned off inside a step's transaction.
  it('rebuilding a parent table inside a step deletes its child rows', async () => {
    expect(await count('spending_plan_items')).toBe(2);
    const [{ sql }] = await db.select<{ sql: string }>("SELECT sql FROM sqlite_master WHERE name = 'spending_plans'");
    await db.transaction([
      { sql: sql.replace('spending_plans', 'spending_plans_new') },
      { sql: 'INSERT INTO spending_plans_new SELECT * FROM spending_plans' },
      { sql: 'DROP TABLE spending_plans' },
      { sql: 'ALTER TABLE spending_plans_new RENAME TO spending_plans' },
    ]);
    expect(await count('spending_plans')).toBe(1);
    expect(await count('spending_plan_items')).toBe(0);
  });

  it('version 2 adds recurring_expenses', async () => {
    await migrate(db);
    const add = (day: number) =>
      db.execute(
        `INSERT INTO recurring_expenses (expense_account_id, merchant, amount, category, day_of_month, next_due_month)
         VALUES (1, 'Rent', 220000, 'fixed_costs', ?, '2027-01')`,
        [day],
      );
    await add(31);
    await expect(add(0)).rejects.toThrow(/CHECK/);
    await expect(add(32)).rejects.toThrow(/CHECK/);
    expect(await count('recurring_expenses')).toBe(1);

    await db.execute('DELETE FROM expense_accounts WHERE id = 1');
    expect(await count('recurring_expenses')).toBe(0);
  });
});
