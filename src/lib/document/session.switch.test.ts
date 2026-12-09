import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, type Harness } from '../testing/harness';
import { NodeFileStore } from '../testing/nodeFileStore';
import { DocumentChangedError } from './errors';
import { lockPathFor, writeLock } from './lock';
import { DEFAULT_TIMINGS } from './session';

const PLANS = 'SELECT name FROM spending_plans';
const addPlan = (name: string) =>
  h.session.db.execute('INSERT INTO spending_plans (name, monthly_income) VALUES (?, 1)', [name]);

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
