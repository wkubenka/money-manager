import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, type Harness } from '../testing/harness';
import { DEFAULT_TIMINGS } from './session';
import { pathsFor, workingIdFor } from './workingCopy';

const { debounceMs, pollMs } = DEFAULT_TIMINGS;
const ACCOUNTS = 'SELECT name FROM net_worth_accounts WHERE is_emergency_fund = 0 ORDER BY id';

let h: Harness;

beforeEach(() => {
  h = makeHarness();
});

afterEach(async () => {
  await h.dispose();
});

const addAccount = (name: string) =>
  h.session.db.execute("INSERT INTO net_worth_accounts (category, name, balance) VALUES ('assets', ?, 100)", [name]);

const theirEdit = (name: string) =>
  h.otherMac.edit(`INSERT INTO net_worth_accounts (category, name, balance) VALUES ('assets', '${name}', 1)`);

/** The open document's accounts other than the emergency fund, in insert order. */
const accounts = async () => (await h.session.db.select<{ name: string }>(ACCOUNTS)).map((r) => r.name);

/** The same, read from the target on the share. */
const targetAccounts = () => h.targetRows<{ name: string }>(ACCOUNTS).map((r) => r.name);

/** The open document passes SQLite's integrity check. */
const quickCheck = () => h.session.db.select('PRAGMA quick_check');

/** The target's working copy on this Mac. */
const workingCopy = async () => pathsFor(h.workingDir, await workingIdFor(h.target)).db;

/** Opens the target, saves `name` to it and closes, leaving a working copy that isn't pending. */
async function saveAndClose(name: string): Promise<void> {
  await h.seedTarget();
  await h.session.openFile(h.target);
  await addAccount(name);
  await h.advance(debounceMs);
  await h.session.close();
}

describe('DocumentSession after the app died mid-transaction', () => {
  it('a pending working copy with a hot journal beside it opens as last committed and is written back', async () => {
    await h.seedTarget();
    await h.session.openFile(h.target);
    await addAccount('Mine');
    h.files.setReachable(false);
    await h.advance(debounceMs);
    await h.session.close();
    // Then the app died in a transaction on the working copy (say, stamping it for a write-back).
    h.crashMidTransaction(await workingCopy());

    // Still offline at launch: shown read-only, rolled back to its last commit.
    await h.session.start();
    expect(h.openView()).toMatchObject({ mode: 'readOnly', readOnlyReason: 'unreachable', hasPendingChanges: true });
    expect(await accounts()).toEqual(['Mine']);
    expect(await quickCheck()).toEqual([{ quick_check: 'ok' }]);

    // The server is back: the change is written back.
    h.files.setReachable(true);
    await h.advance(pollMs);
    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'saved', hasPendingChanges: false });
    expect(targetAccounts()).toEqual(['Mine']);
  });

  it('opening copies the target over a working copy with a stale journal and gets the target intact', async () => {
    await saveAndClose('Cash');
    // The app died in a transaction on the working copy before it was marked pending (say, a first edit).
    h.crashMidTransaction(await workingCopy());
    await theirEdit('Theirs');

    await h.session.openFile(h.target);

    expect(await quickCheck()).toEqual([{ quick_check: 'ok' }]);
    expect(await accounts()).toEqual(['Cash', 'Theirs']);
    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'saved', hasPendingChanges: false });
  });

  it('save as over a file whose working copy has a stale journal gets the saved document intact', async () => {
    await saveAndClose('Cash');
    h.crashMidTransaction(await workingCopy());
    const other = path.join(h.shareRoot, 'Other.astute');
    fs.copyFileSync(h.target, other);
    await h.session.openFile(other);
    await addAccount('From other');

    await h.session.saveAs(h.target);

    expect(h.openView()).toMatchObject({ targetPath: h.target, mode: 'editable', hasPendingChanges: false });
    expect(await quickCheck()).toEqual([{ quick_check: 'ok' }]);
    expect(await accounts()).toEqual(['Cash', 'From other']);
  });
});
