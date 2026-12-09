import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fixture from '../backup/fixtures/backup-v2.json';
import { importBackup } from '../backup/importBackup';
import { validateBackup } from '../backup/schema';
import { NodeDbDriver } from '../testing/nodeDriver';
import { migrate } from './schema';
import { documentSummary } from './summary';

describe('documentSummary', () => {
  let dir: string;
  let driver: NodeDbDriver;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astute-summary-'));
    driver = new NodeDbDriver();
    await driver.open(path.join(dir, 'doc.astute'), { readOnly: false });
    await migrate(driver);
  });

  afterEach(async () => {
    await driver.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('counts each table of an imported backup', async () => {
    const result = validateBackup(structuredClone(fixture));
    if (!result.ok) throw new Error(result.errors.join('\n'));
    await importBackup(driver, result.backup);

    expect(await documentSummary(driver)).toEqual({
      spendingPlans: 2,
      spendingPlanItems: 1,
      netWorthAccounts: 1,
      richLifeVisions: 1,
      expenseAccounts: 1,
      expenses: 1,
      debtScenarios: 2,
    });
  });

  it('counts zero for an empty document', async () => {
    expect(await documentSummary(driver)).toEqual({
      spendingPlans: 0,
      spendingPlanItems: 0,
      netWorthAccounts: 0,
      richLifeVisions: 0,
      expenseAccounts: 0,
      expenses: 0,
      debtScenarios: 0,
    });
  });
});
