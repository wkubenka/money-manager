import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeDbDriver } from '../testing/nodeDriver';
import { APPLICATION_ID, SCHEMA_VERSION, migrate } from './schema';
import { readMeta, stampMeta } from './meta';

let dir: string;
let file: string;
let db: NodeDbDriver;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astute-schema-'));
  file = path.join(dir, 'test.astute');
  db = new NodeDbDriver();
  await db.open(file, { readOnly: false });
});

afterEach(async () => {
  await db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const count = async (table: string) =>
  (await db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0].n;

describe('migrate', () => {
  it('sets application id and schema version', async () => {
    await migrate(db);
    const info = await db.inspect(file);
    expect(info.applicationId).toBe(APPLICATION_ID);
    expect(info.userVersion).toBe(SCHEMA_VERSION);
  });

  it('seeds singleton rows with defaults', async () => {
    await migrate(db);
    const [p] = await db.select(
      'SELECT retirement_age, expected_return, withdrawal_rate, emergency_fund_months FROM profile'
    );
    expect(p).toEqual({ retirement_age: 65, expected_return: 7, withdrawal_rate: 4, emergency_fund_months: 6 });
    const [w] = await db.select(
      'SELECT savings_percent, investments_percent, guilt_free_percent, debt_percent FROM windfall_plan'
    );
    expect(w).toEqual({ savings_percent: 30, investments_percent: 50, guilt_free_percent: 10, debt_percent: 10 });
    expect(await readMeta(db)).toEqual({ saveCounter: 0, lastSavedBy: null, lastSavedAt: null });
  });

  it('migrate twice leaves one row per singleton', async () => {
    await migrate(db);
    await migrate(db);
    expect(await count('profile')).toBe(1);
    expect(await count('windfall_plan')).toBe(1);
    expect(await count('document_meta')).toBe(1);
  });

  it('deleting a plan cascades to its items', async () => {
    await migrate(db);
    await db.execute("INSERT INTO spending_plans (name, monthly_income) VALUES ('P', 100)");
    await db.execute(
      "INSERT INTO spending_plan_items (spending_plan_id, category, name, amount) VALUES (1, 'fixed_costs', 'Rent', 50)"
    );
    await db.execute('DELETE FROM spending_plans WHERE id = 1');
    expect(await count('spending_plan_items')).toBe(0);
  });

  it("deleting a vision category sets visions' category to null", async () => {
    await migrate(db);
    await db.execute("INSERT INTO rich_life_vision_categories (name) VALUES ('Travel')");
    await db.execute("INSERT INTO rich_life_visions (text, rich_life_vision_category_id) VALUES ('Japan', 1)");
    await db.execute('DELETE FROM rich_life_vision_categories WHERE id = 1');
    const [v] = await db.select('SELECT rich_life_vision_category_id AS c FROM rich_life_visions');
    expect(v.c).toBeNull();
  });

  it('stampMeta increments the counter and records computer and time', async () => {
    await migrate(db);
    await stampMeta(db, 'Studio', '2026-12-07T10:00:00.000Z');
    await stampMeta(db, 'Laptop', '2026-12-07T11:00:00.000Z');
    expect(await readMeta(db)).toEqual({
      saveCounter: 2,
      lastSavedBy: 'Laptop',
      lastSavedAt: '2026-12-07T11:00:00.000Z'
    });
  });
});
