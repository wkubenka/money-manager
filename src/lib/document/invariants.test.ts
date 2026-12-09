import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeDbDriver } from '../testing/nodeDriver';
import { migrate } from './schema';
import { applyInvariants } from './invariants';

let dir: string;
let db: NodeDbDriver;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astute-inv-'));
  db = new NodeDbDriver();
  await db.open(path.join(dir, 'test.astute'), { readOnly: false });
  await migrate(db);
});

afterEach(async () => {
  await db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const funds = () => db.select('SELECT * FROM net_worth_accounts WHERE is_emergency_fund = 1');
const addPlan = (name: string, current: number) =>
  db.execute('INSERT INTO spending_plans (name, monthly_income, is_current) VALUES (?, 100, ?)', [name, current]);

describe('applyInvariants', () => {
  it('adds the default emergency fund when missing', async () => {
    await applyInvariants(db);
    const rows = await funds();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      category: 'savings',
      name: 'Emergency Fund',
      balance: 0,
      sort_order: 0,
      is_emergency_fund: 1
    });
  });

  it('does not add a second emergency fund', async () => {
    await applyInvariants(db);
    await applyInvariants(db);
    expect(await funds()).toHaveLength(1);
  });

  it('marks the lowest-id plan current when none is', async () => {
    await addPlan('A', 0);
    await addPlan('B', 0);
    await applyInvariants(db);
    const rows = await db.select('SELECT name FROM spending_plans WHERE is_current = 1');
    expect(rows).toEqual([{ name: 'A' }]);
  });

  it('keeps an existing current plan', async () => {
    await addPlan('A', 0);
    await addPlan('B', 1);
    await applyInvariants(db);
    const rows = await db.select('SELECT name FROM spending_plans WHERE is_current = 1');
    expect(rows).toEqual([{ name: 'B' }]);
  });
});
