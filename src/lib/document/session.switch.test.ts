import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, type Harness } from '../testing/harness';
import { DocumentChangedError } from './errors';

const PLANS = 'SELECT name FROM spending_plans';

let h: Harness;

beforeEach(() => {
  h = makeHarness();
});

afterEach(async () => {
  await h.dispose();
});

async function openSeeded(): Promise<void> {
  await h.seedTarget();
  await h.session.openFile(h.target);
}

/**
 * Makes `call` the next time the session closes the driver, then lets the driver close. Resolves to 'ran' or
 * to what the call rejected with (handled straight away, so a rejection is never left unhandled).
 */
function callAsDriverCloses(call: () => Promise<unknown>): Promise<unknown> {
  return new Promise((resolve) => {
    h.driver.close = () => {
      Reflect.deleteProperty(h.driver, 'close');
      resolve(call().then(() => 'ran', (e: unknown) => e));
      return h.driver.close();
    };
  });
}

describe('DocumentSession switching to another file', () => {
  beforeEach(openSeeded);

  it('a write made while another file opens is refused and never lands in it', async () => {
    const outcome = callAsDriverCloses(() =>
      h.session.db.execute("INSERT INTO spending_plans (name, monthly_income) VALUES ('Stray', 1)"),
    );

    await h.session.createFile(path.join(h.shareRoot, 'Other.astute'));

    expect(await outcome).toBeInstanceOf(DocumentChangedError);
    expect(await h.session.db.select(PLANS)).toEqual([]);
    expect(h.targetRows(PLANS)).toEqual([]);
  });

  it('a read made while another file opens waits, then is refused instead of reaching the closed driver', async () => {
    const outcome = callAsDriverCloses(() => h.session.db.select('SELECT 1 AS x'));

    await h.session.createFile(path.join(h.shareRoot, 'Other.astute'));

    expect(await outcome).toBeInstanceOf(DocumentChangedError);
  });

  it('a read made while the file closes is refused', async () => {
    const outcome = callAsDriverCloses(() => h.session.db.select('SELECT 1 AS x'));

    await h.session.close();

    expect(await outcome).toBeInstanceOf(DocumentChangedError);
  });

  it('a read made while another file turns out unreachable is refused', async () => {
    const outcome = callAsDriverCloses(() => h.session.db.select('SELECT 1 AS x'));

    await h.session.openFile(path.join(h.shareRoot, 'Unmounted', 'X.astute'));

    expect(h.view()).toMatchObject({ kind: 'unreachable' });
    expect(await outcome).toBeInstanceOf(DocumentChangedError);
  });

  it('once the other file is open, reads and writes go to it', async () => {
    await h.session.createFile(path.join(h.shareRoot, 'Other.astute'));

    await h.session.db.execute("INSERT INTO spending_plans (name, monthly_income) VALUES ('Mine', 1)");

    expect(await h.session.db.select(PLANS)).toEqual([{ name: 'Mine' }]);
  });
});
