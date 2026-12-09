import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/types';
import { addItem, createPlan } from '../spending/plans';
import { makeHarness, type Harness } from '../testing/harness';
import { NodeFileStore } from '../testing/nodeFileStore';
import { DocumentChangedError } from './errors';
import { lockPathFor, writeLock } from './lock';
import { DEFAULT_TIMINGS } from './session';

const PLANS = 'SELECT name FROM spending_plans';
const ITEMS = 'SELECT name FROM spending_plan_items';
const INSERT_PLAN = 'INSERT INTO spending_plans (name, monthly_income) VALUES (?, 1)';
const addPlan = (name: string, db: Db = h.session.db) => db.execute(INSERT_PLAN, [name]);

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

/** Resolves to 'ran' or to what the call rejected with (handled straight away, so it's never left unhandled). */
const settle = (call: Promise<unknown>): Promise<unknown> => call.then(() => 'ran', (e: unknown) => e);

/** Runs `start` the next time the session closes the driver, then lets the driver close. Resolves to its result. */
function asDriverCloses<T>(start: () => Promise<T>): Promise<T> {
  return new Promise((resolve) => {
    h.driver.close = () => {
      Reflect.deleteProperty(h.driver, 'close');
      resolve(start());
      return h.driver.close();
    };
  });
}

/** Makes `call` the next time the session closes the driver; resolves to 'ran' or to what it rejected with. */
function callAsDriverCloses(call: () => Promise<unknown>): Promise<unknown> {
  return asDriverCloses(() => settle(call()));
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

  it("a write made while a new file is created over the open file's path is refused", async () => {
    const outcome = callAsDriverCloses(() => addPlan('Stray'));

    await h.session.createFile(h.target);

    expect(await outcome).toBeInstanceOf(DocumentChangedError);
    expect(await h.session.db.select(PLANS)).toEqual([]);
    await h.advance(DEFAULT_TIMINGS.debounceMs);
    expect(h.targetRows(PLANS)).toEqual([]);
  });

  it('a write made during Save As lands in the saved-as file', async () => {
    const copy = path.join(h.shareRoot, 'Copy.astute');
    const outcome = callAsDriverCloses(() => addPlan('Mine'));

    await h.session.saveAs(copy);

    expect(await outcome).toBe('ran');
    await h.advance(DEFAULT_TIMINGS.debounceMs);
    expect(h.fileRows(copy, PLANS)).toEqual([{ name: 'Mine' }]);
    expect(h.targetRows(PLANS)).toEqual([]);
  });

  it("a read made while another file's open stops at the lock warning still runs against the open file", async () => {
    // That open closes nothing, so no call is held: this one is made mid-open, as the other file's lock is read.
    await addPlan('Kept');
    const other = path.join(h.shareRoot, 'Other.astute');
    fs.copyFileSync(h.target, other);
    const theirs = { computer: 'Other Mac', instanceId: 'other-mac-instance', heartbeatAt: Date.now() };
    await writeLock(h.files, other, theirs);
    let outcome!: Promise<unknown>;
    h.files.readText = (p) => {
      if (p === lockPathFor(other)) {
        Reflect.deleteProperty(h.files, 'readText');
        outcome = h.session.db.select(PLANS).then((rows) => rows, (e: unknown) => e);
      }
      return NodeFileStore.prototype.readText.call(h.files, p);
    };

    await h.session.openFile(other);

    expect(h.view()).toMatchObject({ kind: 'lockWarning', targetPath: other });
    expect(await outcome).toEqual([{ name: 'Kept' }]);
    h.session.cancelLockWarning();
    expect(await h.session.db.select(PLANS)).toEqual([{ name: 'Kept' }]);
  });

  it('once the other file is open, reads and writes go to it', async () => {
    await h.session.createFile(path.join(h.shareRoot, 'Other.astute'));

    await h.session.db.execute("INSERT INTO spending_plans (name, monthly_income) VALUES ('Mine', 1)");

    expect(await h.session.db.select(PLANS)).toEqual([{ name: 'Mine' }]);
  });
});

describe('DocumentSession pinned Db and document identity', () => {
  beforeEach(openSeeded);

  const details = { name: 'Mine', monthlyIncome: 500000, grossMonthlyIncome: 0, preTaxInvestments: 0, fixedCostsMiscPercent: 15 };

  it('limit-checked writes the old page started never land in the file opened after them', async () => {
    const db = h.session.pinnedDb();
    const planId = await createPlan(db, details, false);
    await h.session.flush();
    // The other file has the same plan, so a write that got through would find it there.
    const other = path.join(h.shareRoot, 'Other.astute');
    fs.copyFileSync(h.target, other);
    // Started together as the switch closes the old file. Limit checks run one at a time, so the second only
    // starts once the other file is open: a Db that checks the file on screen when each call is made lets it in.
    const outcomes = asDriverCloses(() =>
      Promise.all([
        settle(addItem(db, planId, 'fixed_costs', 'First', 100)),
        settle(addItem(db, planId, 'savings', 'Leak', 100)),
      ]),
    );

    await h.session.openFile(other);

    const [first, second] = await outcomes;
    expect(first).toBeInstanceOf(DocumentChangedError);
    expect(second).toBeInstanceOf(DocumentChangedError);
    expect(await h.session.db.select(ITEMS)).toEqual([]);
    await h.session.flush();
    expect(h.fileRows(other, ITEMS)).toEqual([]);
  });

  it('a pinned Db refuses every call once its file closes, without reaching the driver', async () => {
    const db = h.session.pinnedDb();
    await h.session.close();
    const reached = [vi.spyOn(h.driver, 'select'), vi.spyOn(h.driver, 'execute'), vi.spyOn(h.driver, 'transaction')];

    await expect(db.select(PLANS)).rejects.toBeInstanceOf(DocumentChangedError);
    await expect(addPlan('Stray', db)).rejects.toBeInstanceOf(DocumentChangedError);
    await expect(db.transaction([{ sql: INSERT_PLAN, params: ['Stray'] }])).rejects.toBeInstanceOf(DocumentChangedError);
    for (const spy of reached) expect(spy).not.toHaveBeenCalled();
  });

  it('a pinned Db made with no document showing refuses every call, even once one opens', async () => {
    await h.session.close();
    const db = h.session.pinnedDb();
    await h.session.openFile(h.target);

    await expect(db.select(PLANS)).rejects.toBeInstanceOf(DocumentChangedError);
    await expect(addPlan('Stray', db)).rejects.toBeInstanceOf(DocumentChangedError);
    expect(await h.session.db.select(PLANS)).toEqual([]);
  });

  it('a pinned Db keeps working across Save As, reopening the same file and reconnecting', async () => {
    const db = h.session.pinnedDb();
    const copy = path.join(h.shareRoot, 'Copy.astute');

    const duringSaveAs = callAsDriverCloses(() => addPlan('Saved as', db));
    await h.session.saveAs(copy);
    expect(await duringSaveAs).toBe('ran');

    await h.session.openFile(copy);
    await addPlan('Reopened', db);
    await h.advance(DEFAULT_TIMINGS.debounceMs);

    h.files.setReachable(false);
    await h.advance(DEFAULT_TIMINGS.pollMs);
    expect(h.openView()).toMatchObject({ readOnlyReason: 'unreachable' });
    expect(await db.select(PLANS)).toEqual([{ name: 'Saved as' }, { name: 'Reopened' }]);
    h.files.setReachable(true);
    await h.session.reconnect();
    await addPlan('Reconnected', db);

    const all = [{ name: 'Saved as' }, { name: 'Reopened' }, { name: 'Reconnected' }];
    expect(await db.select(PLANS)).toEqual(all);
    await h.advance(DEFAULT_TIMINGS.debounceMs);
    expect(h.fileRows(copy, PLANS)).toEqual(all);
    expect(h.targetRows(PLANS)).toEqual([]);
  });

  it("the view's document id changes for another file or a new file over the open one's path, not for Save As", async () => {
    const first = h.openView().docId;
    expect(first).toEqual(expect.any(Number));
    const copy = path.join(h.shareRoot, 'Copy.astute');

    await h.session.saveAs(copy);
    expect(h.openView().docId).toBe(first);
    await h.session.openFile(copy);
    expect(h.openView().docId).toBe(first);

    await h.session.createFile(copy);
    const created = h.openView().docId;
    expect(created).not.toBe(first);

    await h.session.openFile(h.target);
    expect(h.openView().docId).not.toBe(created);
    expect(h.openView().docId).not.toBe(first);
  });
});
