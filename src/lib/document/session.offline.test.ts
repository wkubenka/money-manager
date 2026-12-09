import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HARNESS_START, makeHarness, type Harness, type HarnessOptions } from '../testing/harness';
import { NodeDbDriver } from '../testing/nodeDriver';
import { NodeFileStore } from '../testing/nodeFileStore';
import { DocumentError, ReadOnlyError } from './errors';
import { lockPathFor, readLock, writeLock, type LockInfo } from './lock';
import { SCHEMA_VERSION } from './schema';
import { DEFAULT_TIMINGS } from './session';
import { loadRecord, pathsFor, workingIdFor } from './workingCopy';

const { debounceMs, heartbeatMs, pollMs, reconnectWaitMs } = DEFAULT_TIMINGS;
const T0 = HARNESS_START.getTime();
const SMB = 'smb://nas.local/Finance';
const ACCOUNTS = 'SELECT name FROM net_worth_accounts WHERE is_emergency_fund = 0 ORDER BY id';

let h: Harness;

/** Each describe block makes its own harness; this disposes whichever one the test used. */
afterEach(async () => {
  await h.dispose();
  vi.restoreAllMocks();
});

function useHarness(opts: HarnessOptions = {}): void {
  beforeEach(() => {
    h = makeHarness(opts);
  });
}

const addAccount = (name: string) =>
  h.session.db.execute("INSERT INTO net_worth_accounts (category, name, balance) VALUES ('assets', ?, 100)", [name]);

const theirEdit = (name: string) =>
  h.otherMac.edit(`INSERT INTO net_worth_accounts (category, name, balance) VALUES ('assets', '${name}', 1)`);

/** The open document's accounts other than the emergency fund (read from the working copy), in insert order. */
const accounts = async () => (await h.session.db.select<{ name: string }>(ACCOUNTS)).map((r) => r.name);

/** The same, read from a file on the share (the target by default). */
const fileAccounts = (file: string = h.target) => h.fileRows<{ name: string }>(file, ACCOUNTS).map((r) => r.name);

const lockOn = (file: string = h.target): Promise<LockInfo | null> => readLock(h.files, file);
const ourLock = (heartbeatAt: number): LockInfo => ({
  computer: 'This Mac',
  instanceId: 'this-mac-instance',
  heartbeatAt,
});

const workingCopy = async () => pathsFor(h.workingDir, await workingIdFor(h.target));
/** The target's working-copy record as saved on this Mac. */
const savedRecord = async () => loadRecord(h.files, (await workingCopy()).record);
const conflictCopy = (computer: string, stem = 'My Money') =>
  path.join(h.shareRoot, `${stem} (conflict from ${computer} 2026-12-07 1432).astute`);

async function openSeeded(): Promise<void> {
  await h.seedTarget();
  await h.session.openFile(h.target);
}

/** Opens the seeded target, makes a change and loses the server before the write-back. */
async function goOfflineWithChange(name: string): Promise<void> {
  await openSeeded();
  await addAccount(name);
  h.files.setReachable(false);
  await h.advance(debounceMs);
  expect(h.openView()).toMatchObject({ readOnlyReason: 'unreachable', saveState: 'offline' });
}

/** Their save lands on the share while this Mac has an unsaved change: the write-back shows the conflict. */
async function makeConflict(): Promise<void> {
  await openSeeded();
  await theirEdit('Theirs');
  await addAccount('Mine');
  await h.advance(debounceMs);
  expect(h.view()).toMatchObject({ kind: 'conflict', otherComputer: 'Other Mac' });
}

/** Resolves when `files.openSmb` is called; `reach` decides whether that makes the share reachable. */
function watchOpenSmb(reach: boolean): { urls: string[]; opened: Promise<void> } {
  const urls: string[] = [];
  let opened!: () => void;
  const promise = new Promise<void>((resolve) => (opened = resolve));
  h.files.onOpenSmb = (url) => {
    urls.push(url);
    if (reach) h.files.setReachable(true);
    opened();
  };
  return { urls, opened: promise };
}

/** Holds the session's next `cleanupTemps` (an open's share I/O, after its flush) until `release()`. */
function gateCleanupTemps(): { reached: Promise<void>; release: () => void } {
  let release!: () => void;
  let reach!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const reached = new Promise<void>((resolve) => (reach = resolve));
  h.files.cleanupTemps = async (target, olderThanMs) => {
    Reflect.deleteProperty(h.files, 'cleanupTemps');
    reach();
    await held;
    return NodeFileStore.prototype.cleanupTemps.call(h.files, target, olderThanMs);
  };
  return { reached, release };
}

/**
 * Opens the seeded target, then a second file the other Mac holds; a change lands while that open is at its
 * share I/O (after it flushed the current document), so it's still pending when the lock warning goes up.
 */
async function changeAsLockWarningGoesUp(name: string): Promise<string> {
  await openSeeded();
  const second = path.join(h.shareRoot, 'Second.astute');
  fs.copyFileSync(h.target, second);
  await writeLock(h.files, second, { computer: 'Other Mac', instanceId: 'other-mac-instance', heartbeatAt: T0 });
  const gate = gateCleanupTemps();

  const opening = h.session.openFile(second);
  await gate.reached;
  await addAccount(name);
  gate.release();
  await opening;
  expect(h.view()).toMatchObject({ kind: 'lockWarning', targetPath: second });
  expect(fileAccounts()).toEqual([]);
  return second;
}

describe('DocumentSession when the server is unreachable', () => {
  useHarness();

  it('unreachable at launch with a working copy opens read-only', async () => {
    await openSeeded();
    await addAccount('Cash');
    await h.advance(debounceMs);
    await h.session.close();
    h.files.setReachable(false);

    await h.session.start();

    expect(h.openView()).toMatchObject({
      targetPath: h.target,
      mode: 'readOnly',
      readOnlyReason: 'unreachable',
      lockedBy: null,
      saveState: 'saved',
      hasPendingChanges: false,
      server: null,
      meta: { lastSavedBy: 'This Mac' },
    });
    expect(await accounts()).toEqual(['Cash']);
    await expect(addAccount('More')).rejects.toBeInstanceOf(ReadOnlyError);
  });

  it('start with a missing last file shows the unreachable screen, not an OS error', async () => {
    const gone = path.join(h.shareRoot, 'Unmounted', 'My Money.astute');
    await h.settings.set('lastFile', gone);

    await h.session.start();

    expect(h.view()).toEqual({ kind: 'unreachable', targetPath: gone, server: null });
  });

  it('a missing file in a folder that is still there is reported as not found, and the open file stays open', async () => {
    await openSeeded();
    await expect(h.session.openFile(path.join(h.shareRoot, 'Gone.astute'))).rejects.toMatchObject({ code: 'not-found' });
    expect(h.openView().targetPath).toBe(h.target);
  });

  it('starting with a last file that was deleted shows the welcome screen with the reason', async () => {
    await h.settings.set('lastFile', path.join(h.shareRoot, 'Gone.astute'));
    await h.session.start();
    expect(h.view()).toEqual({ kind: 'none', error: "Couldn't find this file. It may have been moved, renamed or deleted." });
  });

  it('a deleted file with unsaved changes on this Mac still opens them read-only', async () => {
    await openSeeded();
    await addAccount('Cash');
    h.files.setReachable(false);
    await h.advance(debounceMs);
    await h.session.close();
    h.files.setReachable(true);
    fs.rmSync(h.target);

    await h.session.openFile(h.target);

    expect(h.openView()).toMatchObject({ mode: 'readOnly', readOnlyReason: 'unreachable', hasPendingChanges: true });
  });

  it('losing the server during a write-back keeps changes and goes read-only', async () => {
    await openSeeded();
    await addAccount('Cash');
    h.files.setReachable(false);

    await h.advance(debounceMs);

    expect(h.openView()).toMatchObject({
      mode: 'readOnly',
      readOnlyReason: 'unreachable',
      saveState: 'offline',
      hasPendingChanges: true,
    });
    expect(await accounts()).toEqual(['Cash']);
    await expect(addAccount('More')).rejects.toBeInstanceOf(ReadOnlyError);
    expect(fileAccounts()).toEqual([]);
  });

  it('a publish that fails goes offline instead of staying at saving', async () => {
    await openSeeded();
    h.files.publish = () => Promise.reject(new Error('connection reset'));
    await addAccount('Cash');

    await h.advance(debounceMs);

    expect(h.openView()).toMatchObject({ readOnlyReason: 'unreachable', saveState: 'offline', hasPendingChanges: true });

    // The next poll finds the server and writes the change back.
    Reflect.deleteProperty(h.files, 'publish');
    await h.advance(pollMs);
    expect(fileAccounts()).toEqual(['Cash']);
    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'saved', hasPendingChanges: false });
  });

  it('a local failure while snapshotting goes back to pending, not saving', async () => {
    await openSeeded();
    h.driver.vacuumInto = () => Promise.reject(new Error('disk full'));
    await addAccount('Cash');

    await expect(h.session.flush()).rejects.toThrow('disk full');

    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'pending', hasPendingChanges: true });
    Reflect.deleteProperty(h.driver, 'vacuumInto');
    await h.session.flush();
    expect(fileAccounts()).toEqual(['Cash']);
    expect(h.openView()).toMatchObject({ saveState: 'saved', hasPendingChanges: false });
  });

  it('pending changes are written back when the server returns', async () => {
    await goOfflineWithChange('Cash');
    const { version } = h.openView();

    // A poll while the server is still gone changes nothing.
    await h.advance(pollMs);
    expect(h.openView()).toMatchObject({ readOnlyReason: 'unreachable', hasPendingChanges: true });

    h.files.setReachable(true);
    await h.advance(pollMs);

    expect(fileAccounts()).toEqual(['Cash']);
    expect(h.openView()).toMatchObject({
      mode: 'editable',
      readOnlyReason: null,
      saveState: 'saved',
      hasPendingChanges: false,
      meta: { lastSavedBy: 'This Mac' },
      // Reopened under the same view: pages keyed on the version reload.
      version: version + 1,
    });
    expect(await lockOn()).toMatchObject({ instanceId: 'this-mac-instance' });
    await addAccount('After');
    await h.advance(debounceMs);
    expect(fileAccounts()).toEqual(['Cash', 'After']);
  });

  it("pending changes that clash with the server's version show the conflict on reconnect", async () => {
    await goOfflineWithChange('Mine');
    await theirEdit('Theirs');
    h.files.setReachable(true);

    await h.session.reconnect();

    expect(h.view()).toMatchObject({ kind: 'conflict', targetPath: h.target, otherComputer: 'Other Mac' });
    expect(fileAccounts()).toEqual(['Theirs']);
    expect(await accounts()).toEqual(['Mine']);
    // Like a conflict found mid-session, the file is held while the user decides.
    expect(await lockOn()).toMatchObject({ instanceId: 'this-mac-instance' });

    // The conflict found on open resolves like any other.
    await h.session.resolveConflict('mine');
    expect(fileAccounts()).toEqual(['Mine']);
    expect(fileAccounts(conflictCopy('Other Mac'))).toEqual(['Theirs']);
    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'saved', hasPendingChanges: false });
  });

  it('a new file that never reached the server does not overwrite one created there since', async () => {
    h.files.publish = () => Promise.reject(new Error('connection reset'));
    await expect(h.session.createFile(h.target)).rejects.toMatchObject({ code: 'save-failed' });
    Reflect.deleteProperty(h.files, 'publish');
    await h.seedTarget();
    await theirEdit('Theirs');

    await h.session.openFile(h.target);

    expect(h.view()).toMatchObject({ kind: 'conflict', otherComputer: 'Other Mac' });
    expect(fileAccounts()).toEqual(['Theirs']);
  });

  it('a file the other Mac upgraded while this Mac was offline closes with too-new', async () => {
    await openSeeded();
    h.files.setReachable(false);
    await h.advance(pollMs);
    expect(h.openView()).toMatchObject({ readOnlyReason: 'unreachable' });
    await h.otherMac.edit(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);

    h.files.setReachable(true);
    await h.advance(pollMs);

    expect(h.view()).toEqual({ kind: 'none', error: new DocumentError('too-new').message });
  });

  it('a target that disappears takes the document offline and lets the lock go stale', async () => {
    await openSeeded();
    await addAccount('Cash');
    // The other Mac moved the file away; the share itself is still there.
    fs.rmSync(h.target);

    await h.advance(debounceMs);

    expect(h.openView()).toMatchObject({ readOnlyReason: 'unreachable', saveState: 'offline', hasPendingChanges: true });
    await h.advance(heartbeatMs);
    expect(await lockOn()).toEqual(ourLock(T0));
    expect(await accounts()).toEqual(['Cash']);
  });

  it('quitting offline with pending changes reports them and saves them on the next connected open', async () => {
    await goOfflineWithChange('Cash');

    expect(await h.session.close()).toEqual({ unsavedChanges: true });
    expect(h.view()).toEqual({ kind: 'none', error: null });

    h.files.setReachable(true);
    await h.session.start();

    expect(fileAccounts()).toEqual(['Cash']);
    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'saved', hasPendingChanges: false });
    expect(await accounts()).toEqual(['Cash']);
  });

  it('a read-only open keeps a pending working copy as it is and never reloads over it', async () => {
    await goOfflineWithChange('Mine');
    await h.session.close();
    h.files.setReachable(true);
    await theirEdit('Theirs');
    await h.otherMac.holdLock();

    // The lock is checked before anything touches the working copy.
    await h.session.openFile(h.target);
    expect(h.view()).toMatchObject({ kind: 'lockWarning' });

    await h.session.openFile(h.target, { readOnly: true });
    expect(h.openView()).toMatchObject({
      mode: 'readOnly',
      readOnlyReason: 'openElsewhere',
      lockedBy: 'Other Mac',
      saveState: 'held',
      hasPendingChanges: true,
    });
    expect(await accounts()).toEqual(['Mine']);

    // Their save isn't loaded over the unsaved change.
    await h.advance(pollMs);
    expect(await accounts()).toEqual(['Mine']);
    expect(h.openView()).toMatchObject({ readOnlyReason: 'openElsewhere', hasPendingChanges: true });

    // Opening it for editing goes through the pending check: their save means a conflict.
    await h.session.openFile(h.target, { ignoreLock: true });
    expect(h.view()).toMatchObject({ kind: 'conflict', otherComputer: 'Other Mac' });
    expect(await accounts()).toEqual(['Mine']);
  });

  it('a document that went offline comes back read-only if the other Mac took the file meanwhile', async () => {
    await goOfflineWithChange('Mine');
    await h.otherMac.holdLock();
    h.files.setReachable(true);

    await h.advance(pollMs);

    expect(h.openView()).toMatchObject({
      mode: 'readOnly',
      readOnlyReason: 'openElsewhere',
      lockedBy: 'Other Mac',
      hasPendingChanges: true,
    });
    expect(await accounts()).toEqual(['Mine']);
    expect(fileAccounts()).toEqual([]);
    expect(await lockOn()).toMatchObject({ computer: 'Other Mac' });
  });

  it('a read-only document that loses the server comes back through the lock check', async () => {
    await h.seedTarget();
    await h.otherMac.holdLock();
    await h.session.openFile(h.target, { readOnly: true });
    expect(h.openView()).toMatchObject({ readOnlyReason: 'openElsewhere', lockedBy: 'Other Mac' });

    h.files.setReachable(false);
    await h.advance(pollMs);
    expect(h.openView()).toMatchObject({ readOnlyReason: 'unreachable', lockedBy: null, saveState: 'offline' });

    // Back while the other Mac still has it: read-only again.
    h.files.setReachable(true);
    await h.advance(pollMs);
    expect(h.openView()).toMatchObject({ readOnlyReason: 'openElsewhere', lockedBy: 'Other Mac' });

    // Gone offline again and back after the other Mac let go: editable.
    h.files.setReachable(false);
    await h.advance(pollMs);
    fs.rmSync(lockPathFor(h.target));
    h.files.setReachable(true);
    await h.advance(pollMs);
    expect(h.openView()).toMatchObject({ mode: 'editable', readOnlyReason: null, lockedBy: null });
    expect(await lockOn()).toMatchObject({ instanceId: 'this-mac-instance' });
  });

  it('resolveConflict theirs keeps mine as a conflict copy', async () => {
    await makeConflict();

    await h.session.resolveConflict('theirs');

    expect(fs.existsSync(conflictCopy('This Mac'))).toBe(true);
    expect(fileAccounts(conflictCopy('This Mac'))).toEqual(['Mine']);
    expect(await accounts()).toEqual(['Theirs']);
    expect(fileAccounts()).toEqual(['Theirs']);
    expect(h.openView()).toMatchObject({
      mode: 'editable',
      saveState: 'saved',
      hasPendingChanges: false,
      meta: { lastSavedBy: 'Other Mac' },
    });
    expect(await lockOn()).toEqual(ourLock(T0 + debounceMs));

    // The new baseline is theirs: the next change is written back without another conflict.
    await addAccount('After');
    await h.advance(debounceMs);
    expect(fileAccounts()).toEqual(['Theirs', 'After']);
  });

  it('resolveConflict mine keeps theirs as a conflict copy and publishes mine', async () => {
    await makeConflict();

    await h.session.resolveConflict('mine');

    expect(fileAccounts(conflictCopy('Other Mac'))).toEqual(['Theirs']);
    expect(fileAccounts()).toEqual(['Mine']);
    expect(await accounts()).toEqual(['Mine']);
    expect(h.openView()).toMatchObject({
      mode: 'editable',
      saveState: 'saved',
      hasPendingChanges: false,
      meta: { lastSavedBy: 'This Mac' },
    });
    expect(await lockOn()).toEqual(ourLock(T0 + debounceMs));
    await addAccount('After');
    await h.advance(debounceMs);
    expect(fileAccounts()).toEqual(['Mine', 'After']);
  });

  it('resolveConflict while the server is gone keeps mine pending and goes offline', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await makeConflict();
    h.files.setReachable(false);

    await h.session.resolveConflict('theirs');

    expect(logged).toHaveBeenCalledOnce();
    expect(h.openView()).toMatchObject({
      mode: 'readOnly',
      readOnlyReason: 'unreachable',
      saveState: 'offline',
      hasPendingChanges: true,
    });
    expect(await accounts()).toEqual(['Mine']);
    expect(fs.existsSync(conflictCopy('This Mac'))).toBe(false);

    // Back online, the conflict comes back.
    h.files.setReachable(true);
    await h.advance(pollMs);
    expect(h.view()).toMatchObject({ kind: 'conflict', otherComputer: 'Other Mac' });
    expect(await accounts()).toEqual(['Mine']);
  });

  it('resolveConflict mine when the target has disappeared keeps mine pending and lets the lock go', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await makeConflict();
    fs.rmSync(h.target);

    await h.session.resolveConflict('mine');

    expect(logged).toHaveBeenCalledOnce();
    expect(h.openView()).toMatchObject({ readOnlyReason: 'unreachable', saveState: 'offline', hasPendingChanges: true });
    expect(await accounts()).toEqual(['Mine']);
    await h.advance(heartbeatMs);
    expect(await lockOn()).toEqual(ourLock(T0));
  });

  it('createFile over a file with unsaved changes on this Mac keeps them as a conflict copy', async () => {
    await goOfflineWithChange('Mine');
    await h.session.close();
    h.files.setReachable(true);

    await h.session.createFile(h.target);

    expect(fileAccounts(conflictCopy('This Mac'))).toEqual(['Mine']);
    expect(fileAccounts()).toEqual([]);
    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'saved', hasPendingChanges: false });
  });

  it('saveAs over a file with unsaved changes on this Mac keeps them as a conflict copy', async () => {
    await goOfflineWithChange('Mine');
    await h.session.close();
    h.files.setReachable(true);
    const other = path.join(h.shareRoot, 'Other.astute');
    fs.copyFileSync(h.target, other);
    await h.session.openFile(other);
    await addAccount('From other');

    await h.session.saveAs(h.target);

    expect(fileAccounts(conflictCopy('This Mac'))).toEqual(['Mine']);
    expect(fileAccounts()).toEqual(['From other']);
    expect(h.openView()).toMatchObject({ targetPath: h.target, mode: 'editable', hasPendingChanges: false });
    expect(await accounts()).toEqual(['From other']);
  });

  it('a change made while the open file is reopened is never copied over', async () => {
    await openSeeded();
    const gate = gateCleanupTemps();
    const reopening = h.session.openFile(h.target);
    await gate.reached;
    h.files.publish = () => Promise.reject(new Error('connection reset'));

    const adding = addAccount('Late');
    gate.release();
    await reopening;
    await adding;

    expect(await accounts()).toEqual(['Late']);
    expect(await savedRecord()).toMatchObject({ pending: true });
    await h.advance(debounceMs);
    expect(h.openView()).toMatchObject({ readOnlyReason: 'unreachable', hasPendingChanges: true });
    expect(await accounts()).toEqual(['Late']);
  });

  it('a write still running in the driver when the open file is reopened is never copied over', async () => {
    await openSeeded();
    // In the app a write is an IPC round trip: hold this one inside the driver.
    let finishWrite!: () => void;
    const writeHeld = new Promise<void>((resolve) => (finishWrite = resolve));
    h.driver.execute = async (sql, params) => {
      Reflect.deleteProperty(h.driver, 'execute');
      await writeHeld;
      return NodeDbDriver.prototype.execute.call(h.driver, sql, params);
    };
    // It finishes once the reopen has read its record and stat'ed the target, or after a few turns if the
    // reopen waits for it first.
    h.files.stat = (p) => {
      if (p === h.target) finishWrite();
      return NodeFileStore.prototype.stat.call(h.files, p);
    };
    h.files.publish = () => Promise.reject(new Error('connection reset'));

    const adding = addAccount('Early');
    const reopening = h.session.openFile(h.target);
    for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
    finishWrite();
    await reopening;
    await adding;

    expect(await accounts()).toEqual(['Early']);
    expect(await savedRecord()).toMatchObject({ pending: true });
  });

  it('a change made while the open file is reopened lands in it and saves without a conflict', async () => {
    await openSeeded();
    const gate = gateCleanupTemps();
    const reopening = h.session.openFile(h.target);
    await gate.reached;

    const adding = addAccount('Late');
    gate.release();
    await reopening;
    await adding;

    expect(await accounts()).toEqual(['Late']);
    await h.advance(debounceMs);
    expect(fileAccounts()).toEqual(['Late']);
    await addAccount('After');
    await h.advance(debounceMs);
    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'saved', hasPendingChanges: false });
    expect(fileAccounts()).toEqual(['Late', 'After']);
  });

  it('resolving a conflict found on open checks the lock first and keeps everything', async () => {
    await goOfflineWithChange('Mine');
    await theirEdit('Theirs');
    h.files.setReachable(true);
    await h.session.reconnect();
    expect(h.view()).toMatchObject({ kind: 'conflict' });
    // The other Mac opens the file anyway while the conflict screen is up.
    await h.otherMac.holdLock();

    await h.session.resolveConflict('mine');

    expect(h.view()).toMatchObject({ kind: 'lockWarning', targetPath: h.target, lock: { computer: 'Other Mac' } });
    expect(fileAccounts()).toEqual(['Theirs']);
    expect(await lockOn()).toMatchObject({ computer: 'Other Mac' });
    expect(fs.existsSync(conflictCopy('Other Mac'))).toBe(false);

    // Cancel goes back to the conflict, with nothing lost.
    h.session.cancelLockWarning();
    expect(h.view()).toMatchObject({ kind: 'conflict', otherComputer: 'Other Mac' });
    expect(await accounts()).toEqual(['Mine']);
    expect(await savedRecord()).toMatchObject({ pending: true });

    // Open anyway takes the file; the conflict is still there to resolve.
    await h.session.openFile(h.target, { ignoreLock: true });
    expect(h.view()).toMatchObject({ kind: 'conflict', otherComputer: 'Other Mac' });
    await h.session.resolveConflict('mine');
    expect(fileAccounts()).toEqual(['Mine']);
    expect(fileAccounts(conflictCopy('Other Mac'))).toEqual(['Theirs']);
    expect(await lockOn()).toMatchObject({ instanceId: 'this-mac-instance' });
  });

  it('resolving a conflict after the other Mac opened the file anyway shows the lock warning', async () => {
    await makeConflict();
    await h.otherMac.holdLock();

    await h.session.resolveConflict('theirs');

    expect(h.view()).toMatchObject({ kind: 'lockWarning', lock: { computer: 'Other Mac' } });
    expect(await lockOn()).toMatchObject({ computer: 'Other Mac' });
    expect(fs.existsSync(conflictCopy('This Mac'))).toBe(false);

    // Open read-only keeps this Mac's unsaved version as it is.
    await h.session.openFile(h.target, { readOnly: true });
    expect(h.openView()).toMatchObject({ readOnlyReason: 'openElsewhere', hasPendingChanges: true });
    expect(await accounts()).toEqual(['Mine']);
    expect(await lockOn()).toMatchObject({ computer: 'Other Mac' });
  });

  it('a second conflict copy in the same minute is numbered instead of replacing the first', async () => {
    await makeConflict();
    await h.session.resolveConflict('theirs');
    await theirEdit('Theirs 2');
    await addAccount('Mine 2');
    await h.advance(debounceMs);
    expect(h.view()).toMatchObject({ kind: 'conflict' });

    await h.session.resolveConflict('theirs');

    const second = path.join(h.shareRoot, 'My Money (conflict from This Mac 2026-12-07 1432) 2.astute');
    expect(fileAccounts(conflictCopy('This Mac'))).toEqual(['Mine']);
    expect(fs.existsSync(second)).toBe(true);
    expect(fileAccounts(second)).toEqual(['Theirs', 'Mine 2']);
    expect(await accounts()).toEqual(['Theirs', 'Theirs 2']);
  });

  it('saveAs writes the new file, switches to it and moves the lock', async () => {
    await openSeeded();
    await addAccount('Cash');
    const copy = path.join(h.shareRoot, "Our Money's Ünsere.astute");

    await h.session.saveAs(copy);

    expect(fileAccounts(copy)).toEqual(['Cash']);
    expect(fileAccounts()).toEqual(['Cash']);
    expect(h.openView()).toMatchObject({
      targetPath: copy,
      mode: 'editable',
      saveState: 'saved',
      hasPendingChanges: false,
      meta: { lastSavedBy: 'This Mac' },
    });
    expect(await lockOn(copy)).toEqual(ourLock(T0));
    expect(await lockOn()).toBeNull();
    expect(await h.settings.get('lastFile')).toBe(copy);
    expect(await h.settings.get('recentFiles')).toEqual([copy, h.target]);

    // Changes now go to the new file only.
    await addAccount('After');
    await h.advance(debounceMs);
    expect(fileAccounts(copy)).toEqual(['Cash', 'After']);
    expect(fileAccounts()).toEqual(['Cash']);
  });

  it("saveAs refuses while changes can't reach the server", async () => {
    await goOfflineWithChange('Cash');
    const copy = path.join(h.shareRoot, 'Copy.astute');
    // Even with the server back, the change hasn't been written back yet: Save As would leave it behind.
    h.files.setReachable(true);

    const error = await h.session.saveAs(copy).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DocumentError);
    expect(error).toMatchObject({ code: 'save-failed' });
    expect(fs.existsSync(copy)).toBe(false);
    expect(h.openView()).toMatchObject({ targetPath: h.target, hasPendingChanges: true });
  });

  it('a change that lands while a lock warning goes up is written back behind it', async () => {
    await changeAsLockWarningGoesUp('Late');

    await h.advance(debounceMs);

    expect(fileAccounts()).toEqual(['Late']);
    h.session.cancelLockWarning();
    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'saved', hasPendingChanges: false });
  });

  it('a change that lands while a lock warning goes up is written back when the document closes', async () => {
    const second = await changeAsLockWarningGoesUp('Late');

    await h.session.openFile(second, { readOnly: true });

    expect(fileAccounts()).toEqual(['Late']);
  });
});

describe('DocumentSession reconnecting to a recorded SMB share', () => {
  useHarness({ smbSource: SMB });

  async function openThenLoseServer(): Promise<void> {
    await openSeeded();
    await h.session.close();
    h.files.setReachable(false);
  }

  it('unreachable at launch tries the recorded SMB share', async () => {
    await openThenLoseServer();
    const smb = watchOpenSmb(true);

    const started = h.session.start();
    await smb.opened;
    await h.advance(500);
    await started;

    expect(smb.urls).toEqual([SMB]);
    expect(h.openView()).toMatchObject({ targetPath: h.target, mode: 'editable', server: 'nas.local' });
    expect(await lockOn()).toMatchObject({ instanceId: 'this-mac-instance' });
  });

  it('unreachable at launch with no working copy shows the unreachable screen', async () => {
    await openThenLoseServer();
    fs.rmSync((await workingCopy()).db);
    const smb = watchOpenSmb(false);

    const started = h.session.start();
    await smb.opened;
    await h.advance(reconnectWaitMs);
    await started;

    expect(smb.urls).toEqual([SMB]);
    expect(h.view()).toEqual({ kind: 'unreachable', targetPath: h.target, server: 'nas.local' });
  });
});

describe('DocumentSession with an apostrophe and non-ASCII characters in the file name', () => {
  useHarness({ fileName: "Our Money's Ünsere.astute" });

  it('conflict copies are named after the file and kept next to it', async () => {
    await makeConflict();

    await h.session.resolveConflict('theirs');

    expect(fileAccounts(conflictCopy('This Mac', "Our Money's Ünsere"))).toEqual(['Mine']);
    expect(fileAccounts()).toEqual(['Theirs']);
  });
});
