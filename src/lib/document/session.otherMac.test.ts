import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HARNESS_START, makeHarness, type Harness } from '../testing/harness';
import { DocumentError, ReadOnlyError } from './errors';
import { readLock, writeLock, type LockInfo } from './lock';
import { SCHEMA_VERSION } from './schema';
import { DEFAULT_TIMINGS } from './session';

const { heartbeatMs, idleMs, lockStaleMs, pollMs, debounceMs } = DEFAULT_TIMINGS;
const T0 = HARNESS_START.getTime();

let h: Harness;

beforeEach(() => {
  h = makeHarness();
});

afterEach(async () => {
  await h.dispose();
  vi.restoreAllMocks();
});

const addAccount = (name: string) =>
  h.session.db.execute("INSERT INTO net_worth_accounts (category, name, balance) VALUES ('assets', ?, 100)", [name]);

const theirEdit = (name: string) =>
  h.otherMac.edit(`INSERT INTO net_worth_accounts (category, name, balance) VALUES ('assets', '${name}', 1)`);

/** Names of the open document's accounts other than the emergency fund, in insert order. */
const accounts = async () =>
  (
    await h.session.db.select<{ name: string }>(
      'SELECT name FROM net_worth_accounts WHERE is_emergency_fund = 0 ORDER BY id',
    )
  ).map((r) => r.name);

/** The same, read from the target on the share. */
const targetAccounts = () =>
  h
    .targetRows<{ name: string }>('SELECT name FROM net_worth_accounts WHERE is_emergency_fund = 0 ORDER BY id')
    .map((r) => r.name);

const lockOnShare = (): Promise<LockInfo | null> => readLock(h.files, h.target);
const ourLock = (heartbeatAt: number): LockInfo => ({
  computer: 'This Mac',
  instanceId: 'this-mac-instance',
  heartbeatAt,
});
const theirLock = (heartbeatAt: number): LockInfo => ({
  computer: 'Other Mac',
  instanceId: 'other-mac-instance',
  heartbeatAt,
});

async function openSeeded(): Promise<void> {
  await h.seedTarget();
  await h.session.openFile(h.target);
}

/** Opens the seeded target and lets it go idle: the poll at `idleMs` releases the lock. */
async function openAndIdle(): Promise<void> {
  await openSeeded();
  await h.advance(idleMs);
  expect(await lockOnShare()).toBeNull();
}

describe('DocumentSession and the other Mac', () => {
  it('opening shows a lock warning when another Mac holds a fresh lock', async () => {
    await h.seedTarget();
    await h.otherMac.holdLock(T0 - 60_000);

    await h.session.openFile(h.target);

    expect(h.view()).toEqual({ kind: 'lockWarning', targetPath: h.target, lock: theirLock(T0 - 60_000) });
    expect(h.driver.openedPaths).toEqual([]);
    expect(await lockOnShare()).toEqual(theirLock(T0 - 60_000));
  });

  it("a lock with a heartbeat in the future (the other Mac's clock runs ahead) counts as fresh", async () => {
    await h.seedTarget();
    await h.otherMac.holdLock(T0 + 10 * 60_000);

    await h.session.openFile(h.target);

    expect(h.view()).toMatchObject({ kind: 'lockWarning', lock: theirLock(T0 + 10 * 60_000) });
  });

  it('a stale lock is ignored and replaced with ours', async () => {
    await h.seedTarget();
    await h.otherMac.holdLock(T0 - lockStaleMs);

    await h.session.openFile(h.target);

    expect(h.openView()).toMatchObject({ mode: 'editable', readOnlyReason: null, lockedBy: null });
    expect(await lockOnShare()).toEqual(ourLock(T0));
  });

  it('a fresh lock left by this computer (before a relaunch) is replaced', async () => {
    await h.seedTarget();
    await writeLock(h.files, h.target, { ...ourLock(T0 - 30_000), instanceId: 'previous-launch' });

    await h.session.openFile(h.target);

    expect(h.openView()).toMatchObject({ mode: 'editable' });
    expect(await lockOnShare()).toEqual(ourLock(T0));
  });

  it('open anyway takes the file despite the lock', async () => {
    await h.seedTarget();
    await h.otherMac.holdLock();
    await h.session.openFile(h.target);
    expect(h.view().kind).toBe('lockWarning');

    await h.session.openFile(h.target, { ignoreLock: true });

    expect(h.openView()).toMatchObject({ mode: 'editable', readOnlyReason: null });
    expect(await lockOnShare()).toEqual(ourLock(T0));
    await addAccount('Mine');
    await h.advance(debounceMs);
    expect(targetAccounts()).toEqual(['Mine']);
  });

  it("open read-only leaves the other Mac's lock alone and rejects writes with ReadOnlyError", async () => {
    await h.seedTarget();
    await h.otherMac.holdLock();

    await h.session.openFile(h.target, { readOnly: true });

    expect(h.openView()).toMatchObject({
      targetPath: h.target,
      mode: 'readOnly',
      readOnlyReason: 'openElsewhere',
      lockedBy: 'Other Mac',
      saveState: 'saved',
      hasPendingChanges: false,
      meta: { lastSavedBy: 'Other Mac' },
    });
    await expect(addAccount('Mine')).rejects.toBeInstanceOf(ReadOnlyError);
    expect(await h.session.db.select('SELECT name FROM net_worth_accounts WHERE is_emergency_fund = 1')).toEqual([
      { name: 'Emergency Fund' },
    ]);
    await h.advance(heartbeatMs);
    expect(await lockOnShare()).toEqual(theirLock(T0));
  });

  it('cancelLockWarning returns to none', async () => {
    await h.seedTarget();
    await h.otherMac.holdLock();
    await h.session.openFile(h.target);

    h.session.cancelLockWarning();

    expect(h.view()).toEqual({ kind: 'none', error: null });
  });

  it('cancelLockWarning returns to the document that is still open', async () => {
    await openSeeded();
    const second = path.join(h.shareRoot, 'Second.astute');
    fs.copyFileSync(h.target, second);
    await writeLock(h.files, second, theirLock(T0));
    const before = h.openView();

    await h.session.openFile(second);
    expect(h.view()).toMatchObject({ kind: 'lockWarning', targetPath: second });
    h.session.cancelLockWarning();

    expect(h.view()).toEqual(before);
    await addAccount('Still here');
    await h.advance(debounceMs);
    expect(targetAccounts()).toEqual(['Still here']);
    expect(await readLock(h.files, second)).toEqual(theirLock(T0));
  });

  it('heartbeat refreshes our lock', async () => {
    await openSeeded();
    expect(await lockOnShare()).toEqual(ourLock(T0));

    await h.advance(heartbeatMs);
    expect(await lockOnShare()).toEqual(ourLock(T0 + heartbeatMs));

    await h.advance(heartbeatMs);
    expect(await lockOnShare()).toEqual(ourLock(T0 + 2 * heartbeatMs));
  });

  it("heartbeat does not overwrite another Mac's fresh lock", async () => {
    await openSeeded();
    await h.advance(10_000);
    // The other Mac chose Open anyway.
    await h.otherMac.holdLock();

    await h.advance(heartbeatMs);

    expect(await lockOnShare()).toEqual(theirLock(T0 + 10_000));
  });

  /** Opens the seeded target; this Mac then sleeps past `lockStaleMs` and the other Mac opens the file. */
  async function otherMacTakesFileWhileAsleep(): Promise<LockInfo | null> {
    await openSeeded();
    await h.advance(heartbeatMs - 1000);
    // Timers resume where they were on wake: the next heartbeat is still 1 s away.
    vi.setSystemTime(Date.now() + lockStaleMs);
    await h.otherMac.holdLock();
    return lockOnShare();
  }

  it('heartbeat that finds the other Mac took the file writes back, then goes read-only', async () => {
    const theirs = await otherMacTakesFileWhileAsleep();
    // Awake again, a change just before the heartbeat.
    await addAccount('Mine');

    await h.advance(1000);

    expect(targetAccounts()).toEqual(['Mine']);
    expect(h.openView()).toMatchObject({
      mode: 'readOnly',
      readOnlyReason: 'openElsewhere',
      lockedBy: 'Other Mac',
      saveState: 'saved',
      hasPendingChanges: false,
    });
    await expect(addAccount('Later')).rejects.toBeInstanceOf(ReadOnlyError);
    expect(await lockOnShare()).toEqual(theirs);

    // Nothing takes the file back from the other Mac: not the heartbeat, not closing.
    await h.advance(heartbeatMs);
    expect(await lockOnShare()).toEqual(theirs);
    await h.session.close();
    expect(await lockOnShare()).toEqual(theirs);
  });

  it('heartbeat that finds the other Mac took the file goes read-only even when the write-back fails', async () => {
    await otherMacTakesFileWhileAsleep();
    await addAccount('Mine');
    vi.spyOn(h.driver, 'vacuumInto').mockRejectedValueOnce(new Error('disk full'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await h.advance(1000);

    expect(h.openView()).toMatchObject({
      mode: 'readOnly',
      readOnlyReason: 'openElsewhere',
      lockedBy: 'Other Mac',
      saveState: 'held',
      hasPendingChanges: true,
    });
    await expect(addAccount('Later')).rejects.toBeInstanceOf(ReadOnlyError);
  });

  it('heartbeat that finds the other Mac took the file stays offline if the write-back cannot reach it', async () => {
    const theirs = await otherMacTakesFileWhileAsleep();
    await addAccount('Mine');
    // The file was moved away on the other Mac; its lock is still there.
    fs.rmSync(h.target);

    await h.advance(1000);

    expect(h.openView()).toMatchObject({
      mode: 'readOnly',
      readOnlyReason: 'unreachable',
      saveState: 'offline',
      hasPendingChanges: true,
    });
    expect(await accounts()).toEqual(['Mine']);
    expect(await lockOnShare()).toEqual(theirs);
  });

  it('heartbeat that finds the other Mac took the file behind a lock warning leaves it read-only for Cancel', async () => {
    const theirs = await otherMacTakesFileWhileAsleep();
    const second = path.join(h.shareRoot, 'Second.astute');
    fs.copyFileSync(h.target, second);
    await writeLock(h.files, second, theirLock(Date.now()));
    await h.session.openFile(second);
    expect(h.view()).toMatchObject({ kind: 'lockWarning', targetPath: second });

    await h.advance(1000);
    h.session.cancelLockWarning();

    expect(h.openView()).toMatchObject({
      targetPath: h.target,
      mode: 'readOnly',
      readOnlyReason: 'openElsewhere',
      lockedBy: 'Other Mac',
    });
    expect(await lockOnShare()).toEqual(theirs);
  });

  it('an external change with nothing pending reloads and shows a notice', async () => {
    await openSeeded();
    const { version } = h.openView();
    await theirEdit('Theirs');

    await h.session.checkForChanges();

    expect(h.openView()).toMatchObject({
      mode: 'editable',
      saveState: 'saved',
      hasPendingChanges: false,
      notice: 'Loaded changes from Other Mac.',
      version: version + 1,
      meta: { lastSavedBy: 'Other Mac' },
    });
    expect(await accounts()).toEqual(['Theirs']);

    h.session.dismissNotice();
    expect(h.openView().notice).toBeNull();

    // The new baseline matches what was loaded: no second reload, and our next save is no conflict.
    await h.session.checkForChanges();
    expect(h.openView().version).toBe(version + 1);
    await addAccount('Mine');
    await h.advance(debounceMs);
    expect(targetAccounts()).toEqual(['Theirs', 'Mine']);
    expect(h.openView()).toMatchObject({ saveState: 'saved', meta: { lastSavedBy: 'This Mac' } });
  });

  it('an external change while changes are pending shows the conflict instead of reloading', async () => {
    await openSeeded();
    await addAccount('Mine');
    await theirEdit('Theirs');

    await h.session.checkForChanges();

    expect(h.view()).toMatchObject({ kind: 'conflict', targetPath: h.target, otherComputer: 'Other Mac' });
    expect(await accounts()).toEqual(['Mine']);
    expect(targetAccounts()).toEqual(['Theirs']);
  });

  it('a reload that finds a newer schema closes the file with too-new', async () => {
    await openSeeded();
    await h.otherMac.edit(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);

    await h.session.checkForChanges();

    expect(h.view()).toEqual({ kind: 'none', error: new DocumentError('too-new').message });
    expect(await lockOnShare()).toBeNull();
  });

  it('polling picks up external changes without focus', async () => {
    await openSeeded();
    await theirEdit('Theirs');

    await h.advance(pollMs - 1);
    expect(await accounts()).toEqual([]);

    await h.advance(1);
    expect(await accounts()).toEqual(['Theirs']);
    expect(h.openView()).toMatchObject({ notice: 'Loaded changes from Other Mac.', version: 1 });
  });

  it('read-only (open elsewhere) reloads when the other Mac saves', async () => {
    await h.seedTarget();
    await h.otherMac.holdLock();
    await h.session.openFile(h.target, { readOnly: true });
    await theirEdit('Theirs');

    await h.advance(pollMs);

    expect(await accounts()).toEqual(['Theirs']);
    expect(h.openView()).toMatchObject({
      mode: 'readOnly',
      readOnlyReason: 'openElsewhere',
      lockedBy: 'Other Mac',
      notice: 'Loaded changes from Other Mac.',
      version: 1,
    });
    expect(await lockOnShare()).toEqual(theirLock(T0));
  });

  it('read-only names whoever holds the lock when the other Mac saves', async () => {
    await h.seedTarget();
    await h.otherMac.holdLock();
    await h.session.openFile(h.target, { readOnly: true });
    await writeLock(h.files, h.target, { computer: 'Spare iMac', instanceId: 'spare-imac', heartbeatAt: T0 });
    await theirEdit('Theirs');

    await h.advance(pollMs);

    expect(h.openView()).toMatchObject({ readOnlyReason: 'openElsewhere', lockedBy: 'Spare iMac', version: 1 });
  });

  it('idle flushes and releases the lock', async () => {
    await openSeeded();
    await h.advance(idleMs - 1000);
    expect(await lockOnShare()).toMatchObject({ instanceId: 'this-mac-instance' });
    await addAccount('Cash');

    // The poll at idleMs, before the debounce is due, writes back and lets go of the file.
    await h.advance(1000);

    expect(targetAccounts()).toEqual(['Cash']);
    expect(await lockOnShare()).toBeNull();
    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'saved', hasPendingChanges: false });

    // The heartbeat has stopped.
    await h.advance(2 * heartbeatMs);
    expect(await lockOnShare()).toBeNull();
  });

  it('activity after idle reloads external changes and retakes the lock', async () => {
    await openAndIdle();
    await theirEdit('Theirs');

    h.session.noteActivity();
    await h.session.settled();

    const now = T0 + idleMs;
    expect(await accounts()).toEqual(['Theirs']);
    expect(h.openView()).toMatchObject({ mode: 'editable', notice: 'Loaded changes from Other Mac.', version: 1 });
    expect(await lockOnShare()).toEqual(ourLock(now));

    // The heartbeat runs again.
    await h.advance(heartbeatMs);
    expect(await lockOnShare()).toEqual(ourLock(now + heartbeatMs));
  });

  it('activity after idle shows a lock warning if the other Mac now holds the file', async () => {
    await openAndIdle();
    await h.otherMac.holdLock();

    h.session.noteActivity();
    await h.session.settled();

    expect(h.view()).toEqual({ kind: 'lockWarning', targetPath: h.target, lock: theirLock(T0 + idleMs) });
    await expect(addAccount('Mine')).rejects.toBeInstanceOf(ReadOnlyError);
    expect(await lockOnShare()).toEqual(theirLock(T0 + idleMs));
    h.session.cancelLockWarning();
    expect(h.view()).toEqual({ kind: 'none', error: null });
  });

  it('a resume that fails after closing the document shows the error, not a dead editable view', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await openAndIdle();
    await h.otherMac.holdLock();
    h.driver.close = () => Promise.reject(new Error('disk I/O error'));

    h.session.noteActivity();
    await h.session.settled();

    Reflect.deleteProperty(h.driver, 'close');
    expect(logged).toHaveBeenCalledOnce();
    expect(h.view()).toEqual({ kind: 'none', error: 'disk I/O error' });
    await expect(addAccount('Mine')).rejects.toBeInstanceOf(ReadOnlyError);
  });

  it('a write after idle waits for the resume', async () => {
    await openAndIdle();
    await theirEdit('Theirs');

    h.session.noteActivity();
    await addAccount('Mine');

    expect(await accounts()).toEqual(['Theirs', 'Mine']);
    expect(await lockOnShare()).toEqual(ourLock(T0 + idleMs));
    await h.advance(debounceMs);
    expect(targetAccounts()).toEqual(['Theirs', 'Mine']);
    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'saved', hasPendingChanges: false });
  });
});
