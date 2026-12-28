import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMINGS } from '../document/session';
import { makeHarness, type Harness } from '../testing/harness';
import { RecurringRunner } from './recurringRunner';

const { debounceMs, idleMs, pollMs } = DEFAULT_TIMINGS;
const HOUR = 3_600_000;

let h: Harness;
let runner: RecurringRunner;
let stop: () => void;

// The harness clock starts on 2026-12-07 at 14:32.
beforeEach(() => {
  h = makeHarness();
  runner = new RecurringRunner(h.session);
  stop = runner.start();
});

afterEach(async () => {
  stop();
  await runner.settled();
  await h.dispose();
  vi.restoreAllMocks();
});

const addAccount = () => h.otherMac.edit("INSERT INTO expense_accounts (name) VALUES ('Checking')");
const addItem = (day: number) =>
  h.otherMac.edit(
    `INSERT INTO recurring_expenses (expense_account_id, merchant, amount, category, day_of_month, next_due_month)
     VALUES (1, 'Rent', 220000, 'fixed_costs', ${day}, '2026-12')`,
  );

async function seed(day?: number) {
  await h.seedTarget();
  await addAccount();
  if (day !== undefined) await addItem(day);
}

async function open(opts = {}) {
  await h.session.openFile(h.target, opts);
  await settled();
}

/** The session first: a resume or reload it has under way may ask the runner for a check. */
async function settled() {
  await h.session.settled();
  await runner.settled();
  await h.session.settled();
}

/** What the app does when someone clicks, types or comes back to it. */
async function use() {
  h.session.noteActivity();
  runner.noteActivity();
  await settled();
}

const dates = async () => (await h.driver.select<{ date: string }>('SELECT date FROM expenses ORDER BY id')).map((r) => r.date);
const locked = () => fs.existsSync(`${h.target}.lock`);

describe('RecurringRunner', () => {
  it("adds what's due when a file opens, and saves it", async () => {
    await seed(5);
    await open();
    expect(await dates()).toEqual(['2026-12-05']);
    await h.advance(debounceMs);
    expect(h.targetRows('SELECT date, merchant FROM expenses')).toEqual([{ date: '2026-12-05', merchant: 'Rent' }]);
  });

  it('reloads the pages after adding', async () => {
    await seed(5);
    const versions: number[] = [];
    const unsubscribe = h.session.view.subscribe((v) => {
      if (v.kind === 'open' && !versions.includes(v.version)) versions.push(v.version);
    });
    await open();
    unsubscribe();
    expect(versions).toHaveLength(2);
  });

  it('leaves a file with nothing due unchanged', async () => {
    await seed(8);
    await open();
    const { version } = h.openView();
    await use();
    expect(h.openView()).toMatchObject({ version, hasPendingChanges: false, saveState: 'saved' });
    expect(await dates()).toEqual([]);
  });

  it('adds nothing to a read-only file until it can be edited', async () => {
    await seed(5);
    await open({ readOnly: true });
    await use();
    expect(await dates()).toEqual([]);
    await open();
    expect(await dates()).toEqual(['2026-12-05']);
  });

  it('an app left open overnight adds at the next use, not at midnight', async () => {
    await seed(8);
    await open();
    await h.advance(12 * HOUR);
    await runner.settled();
    expect(await dates()).toEqual([]);
    expect(locked()).toBe(false);

    await use();
    expect(await dates()).toEqual(['2026-12-08']);
    expect(locked()).toBe(true);
  });

  it("the other Mac's save doesn't wake an idle file", async () => {
    await seed();
    await open();
    await h.advance(idleMs + pollMs);
    expect(locked()).toBe(false);

    await addItem(5);
    await h.advance(pollMs);
    await settled();
    expect(await dates()).toEqual([]);
    expect(locked()).toBe(false);

    await use();
    expect(await dates()).toEqual(['2026-12-05']);
  });

  it('a save picked up just as the file goes idle waits for the next use', async () => {
    await seed();
    await open();
    await h.advance(idleMs - pollMs);
    expect(locked()).toBe(true);
    // The poll that loads this save also lets go of the lock.
    await addItem(5);
    await h.advance(pollMs);
    await settled();
    expect(await h.driver.select('SELECT id FROM recurring_expenses')).toHaveLength(1);
    expect(await dates()).toEqual([]);
    expect(locked()).toBe(false);

    await use();
    expect(await dates()).toEqual(['2026-12-05']);
  });

  it('a new day reloads the pages once, even with nothing due', async () => {
    await seed();
    await open();
    const { version } = h.openView();
    vi.setSystemTime(new Date(2026, 11, 8, 9, 0));
    await use();
    expect(h.openView().version).toBe(version + 1);
    await use();
    expect(h.openView().version).toBe(version + 1);
  });

  it('a new day reloads the pages of a read-only file too', async () => {
    await seed();
    await open({ readOnly: true });
    const { version } = h.openView();
    vi.setSystemTime(new Date(2026, 11, 8, 9, 0));
    await use();
    expect(h.openView().version).toBe(version + 1);
  });

  it('a failed add leaves the file open and tries again at the next use', async () => {
    await seed(5);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const transaction = h.driver.transaction.bind(h.driver);
    vi.spyOn(h.driver, 'transaction').mockImplementation((statements) =>
      statements.some((s) => s.sql.includes('INSERT INTO expenses')) && logged.mock.calls.length === 0
        ? Promise.reject(new Error('disk full'))
        : transaction(statements),
    );
    await open();
    expect(logged).toHaveBeenCalledOnce();
    expect(h.openView().mode).toBe('editable');
    expect(await dates()).toEqual([]);

    await use();
    expect(await dates()).toEqual(['2026-12-05']);
  });

  it('a check never writes to a file opened meanwhile', async () => {
    await seed(5);
    const other = path.join(h.shareRoot, 'Other.astute');
    await Promise.all([h.session.openFile(h.target), h.session.createFile(other)]);
    await settled();
    expect(h.openView().targetPath).toBe(other);
    expect(await dates()).toEqual([]);
  });
});
