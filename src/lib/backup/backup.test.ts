import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../document/schema';
import { makeHarness } from '../testing/harness';
import { NodeDbDriver } from '../testing/nodeDriver';
import fixture from './fixtures/backup-v2.json';
import { importBackup } from './importBackup';
import { OLD_BACKUP_MESSAGE, validateBackup, type Backup } from './schema';

/** A fresh deep copy of the fixture, which tests then bend out of shape. */
const data = (): any => structuredClone(fixture);

function valid(raw: unknown): Backup {
  const result = validateBackup(raw);
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.backup;
}

describe('validateBackup', () => {
  it('accepts the format 2 fixture', () => {
    expect(validateBackup(data())).toMatchObject({ ok: true });
  });

  it('rejects an old-format backup with the oldBackup message', () => {
    const d = data();
    delete d.meta.format;
    expect(validateBackup(d)).toEqual({ ok: false, errors: [OLD_BACKUP_MESSAGE] });
  });

  it('rejects a backup from another migration with the oldBackup message', () => {
    const d = data();
    d.meta.migration = '2026_03_11_000002_add_category_to_rich_life_visions_table';
    expect(validateBackup(d)).toEqual({ ok: false, errors: [OLD_BACKUP_MESSAGE] });
  });

  it('rejects an unknown spending category', () => {
    const d = data();
    d.spending_plans[0].items[0].category = 'fun';
    const result = validateBackup(d);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors[0]).toContain('spending_plans.0.items.0.category');
  });

  it('rejects a debt scenario with an unknown strategy', () => {
    const d = data();
    d.debt_scenarios[1].strategy = 'random';
    const result = validateBackup(d);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors[0]).toContain('debt_scenarios.1.strategy');
  });

  it('rejects a format 2 backup missing windfall_plan', () => {
    const d = data();
    delete d.windfall_plan;
    const result = validateBackup(d);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors[0]).toContain('windfall_plan');
  });

  it('rejects a date that is not a real calendar date, as the old date_format:Y-m-d rule did', () => {
    for (const bad of ['1990-02-30', '2026-13-01', '2026-00-10']) {
      const d = data();
      d.profile.date_of_birth = bad;
      expect(validateBackup(d).ok).toBe(false);
    }
    const d = data();
    d.profile.date_of_birth = '2000-02-29';
    expect(validateBackup(d).ok).toBe(true);
  });

  it('accepts expected_return given as the string "8.0" and stores 8', async () => {
    const d = data();
    d.profile.expected_return = '8.0';
    expect(valid(d).profile.expected_return).toBe(8);
    d.profile.expected_return = 'lots';
    expect(validateBackup(d).ok).toBe(false);
  });

  it('accepts 0/1 booleans and a numeric interest_rate string', () => {
    const d = data();
    d.spending_plans[0].is_current = 1;
    d.net_worth_accounts[0].interest_rate = '19.99';
    const b = valid(d);
    expect(b.spending_plans[0].is_current).toBe(1);
    expect(b.net_worth_accounts[0].interest_rate).toBe(19.99);
  });
});

describe('importBackup', () => {
  let dir: string;
  let driver: NodeDbDriver;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astute-backup-'));
    driver = new NodeDbDriver();
    await driver.open(path.join(dir, 'doc.astute'), { readOnly: false });
    // Same state a new document is in when the session fills it: migrated, invariants not yet applied.
    await migrate(driver);
  });

  afterEach(async () => {
    await driver.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('imports every section', async () => {
    await importBackup(driver, valid(data()));

    expect(await driver.select('SELECT name, is_current FROM spending_plans ORDER BY id')).toEqual([
      { name: 'Imported Plan', is_current: 1 },
      { name: 'Old Plan', is_current: 0 },
    ]);
    expect(
      await driver.select(
        `SELECT i.name, i.amount, i.category FROM spending_plan_items i
         JOIN spending_plans p ON p.id = i.spending_plan_id WHERE p.name = 'Imported Plan'`
      )
    ).toEqual([{ name: 'Mortgage', amount: 200000, category: 'fixed_costs' }]);
    expect(await driver.select('SELECT name, balance, is_emergency_fund FROM net_worth_accounts')).toEqual([
      { name: 'Emergency Fund', balance: 1000000, is_emergency_fund: 1 },
    ]);
    expect(
      await driver.select(
        `SELECT v.text, c.name AS category FROM rich_life_visions v
         JOIN rich_life_vision_categories c ON c.id = v.rich_life_vision_category_id`
      )
    ).toEqual([{ text: 'Be generous', category: 'Generosity' }]);
    expect(
      await driver.select(
        `SELECT a.name AS account, e.merchant, e.amount, e.category, e.date, e.is_imported, e.reference_number
         FROM expenses e JOIN expense_accounts a ON a.id = e.expense_account_id`
      )
    ).toEqual([
      { account: 'Chase', merchant: 'Costco', amount: 15000, category: 'guilt_free', date: '2026-02-15', is_imported: 0, reference_number: null },
    ]);
    expect(await driver.select('SELECT * FROM windfall_plan')).toMatchObject([
      { savings_percent: 20, investments_percent: 50, guilt_free_percent: 20, debt_percent: 10 },
    ]);
    expect(
      await driver.select('SELECT name, strategy, extra_payment_cents, lump_sum_cents, lump_sum_month FROM debt_scenarios ORDER BY sort_order')
    ).toEqual([
      { name: 'Baseline', strategy: 'avalanche', extra_payment_cents: 0, lump_sum_cents: 0, lump_sum_month: 1 },
      { name: 'Aggressive', strategy: 'snowball', extra_payment_cents: 50000, lump_sum_cents: 200000, lump_sum_month: 3 },
    ]);
    expect(await driver.select('SELECT * FROM profile')).toMatchObject([
      { date_of_birth: '1990-01-15', retirement_age: 60, expected_return: 8, withdrawal_rate: 3.5, emergency_fund_months: 9 },
    ]);
  });

  it('keeps null profile fields null instead of filling in defaults', async () => {
    const d = data();
    d.profile.retirement_age = null;
    d.profile.expected_return = null;
    d.profile.withdrawal_rate = null;

    await importBackup(driver, valid(d));

    expect(await driver.select('SELECT retirement_age, expected_return, withdrawal_rate FROM profile')).toEqual([
      { retirement_age: null, expected_return: null, withdrawal_rate: null },
    ]);
  });

  it('adds the default emergency fund when the backup has none', async () => {
    const d = data();
    d.net_worth_accounts = [];
    await importBackup(driver, valid(d));
    expect(await driver.select('SELECT name, balance, is_emergency_fund FROM net_worth_accounts')).toEqual([
      { name: 'Emergency Fund', balance: 0, is_emergency_fund: 1 },
    ]);
  });

  it('marks the lowest-id plan current when none is', async () => {
    const d = data();
    d.spending_plans[0].is_current = false;
    await importBackup(driver, valid(d));
    expect(await driver.select('SELECT name FROM spending_plans WHERE is_current = 1')).toEqual([
      { name: 'Imported Plan' },
    ]);
  });
});

describe('DocumentSession.importBackupTo', () => {
  it('importBackupTo creates the file on the share and opens it editable', async () => {
    const h = makeHarness();
    try {
      await h.session.importBackupTo(h.target, valid(data()));

      expect(h.targetRows('SELECT name FROM spending_plans ORDER BY id')).toEqual([
        { name: 'Imported Plan' },
        { name: 'Old Plan' },
      ]);
      expect(h.targetRows('SELECT name FROM debt_scenarios ORDER BY sort_order')).toEqual([
        { name: 'Baseline' },
        { name: 'Aggressive' },
      ]);
      expect(h.openView()).toMatchObject({
        targetPath: h.target,
        mode: 'editable',
        saveState: 'saved',
        hasPendingChanges: false,
      });
      expect(h.targetRows('SELECT name, balance, is_emergency_fund FROM net_worth_accounts')).toEqual([
        { name: 'Emergency Fund', balance: 1000000, is_emergency_fund: 1 },
      ]);
      expect(await h.session.db.select('SELECT retirement_age FROM profile')).toEqual([{ retirement_age: 60 }]);
    } finally {
      await h.dispose();
    }
  });
});
