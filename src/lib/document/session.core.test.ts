import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HARNESS_START, makeHarness, type Harness } from '../testing/harness';
import { DocumentError } from './errors';
import { lockPathFor } from './lock';
import { APPLICATION_ID, SCHEMA_VERSION } from './schema';

let h: Harness;

beforeEach(() => {
  h = makeHarness();
});

afterEach(async () => {
  await h.dispose();
});

const addAccount = (name: string) =>
  h.session.db.execute("INSERT INTO net_worth_accounts (category, name, balance) VALUES ('assets', ?, 100)", [name]);

/** Names of the target's accounts other than the emergency fund, in insert order. */
const targetAccounts = () =>
  h
    .targetRows<{ name: string }>('SELECT name FROM net_worth_accounts WHERE is_emergency_fund = 0 ORDER BY id')
    .map((r) => r.name);

async function openSeeded(): Promise<void> {
  await h.seedTarget();
  await h.session.openFile(h.target);
}

describe('DocumentSession core', () => {
  it('createFile writes a valid Astute file to the target', async () => {
    await h.session.createFile(h.target);

    const info = await h.inspectTarget();
    expect(info.applicationId).toBe(APPLICATION_ID);
    expect(info.userVersion).toBe(SCHEMA_VERSION);
    expect(h.targetRows('SELECT name FROM net_worth_accounts WHERE is_emergency_fund = 1')).toEqual([
      { name: 'Emergency Fund' },
    ]);
    expect(h.openView()).toMatchObject({
      targetPath: h.target,
      mode: 'editable',
      saveState: 'saved',
      hasPendingChanges: false,
      meta: { saveCounter: 1, lastSavedBy: 'This Mac' },
    });
  });

  it('openFile never opens the share path with SQLite', async () => {
    await openSeeded();
    await addAccount('Cash');
    await h.advance(1500);
    await h.session.close();

    expect(targetAccounts()).toEqual(['Cash']);
    expect(h.driver.openedPaths.length).toBeGreaterThan(0);
    for (const opened of h.driver.openedPaths) {
      expect(opened.startsWith(h.workingDir + path.sep)).toBe(true);
    }
  });

  it('a change is written back after the debounce', async () => {
    await openSeeded();
    await addAccount('Cash');

    await h.advance(1499);
    expect(targetAccounts()).toEqual([]);

    await h.advance(1);
    expect(targetAccounts()).toEqual(['Cash']);
    expect(h.openView().saveState).toBe('saved');
    expect(h.openView().meta.lastSavedBy).toBe('This Mac');
  });

  it('several quick changes are written back once', async () => {
    await openSeeded();
    const before = h.files.publishCount;

    await addAccount('A');
    await h.advance(1000);
    await addAccount('B');
    await h.advance(1000);
    await addAccount('C');
    await h.advance(1500);

    expect(h.files.publishCount).toBe(before + 1);
    expect(targetAccounts()).toEqual(['A', 'B', 'C']);
  });

  it('a change made during a write-back triggers a second write-back', async () => {
    await openSeeded();
    const before = h.files.publishCount;
    const gate = h.gatePublish();

    await addAccount('A');
    await vi.advanceTimersByTimeAsync(1500);
    await gate.reached;
    await addAccount('B');
    gate.release();
    await h.session.settled();

    expect(h.files.publishCount).toBe(before + 1);
    expect(targetAccounts()).toEqual(['A']);
    expect(h.openView()).toMatchObject({ saveState: 'pending', hasPendingChanges: true });

    await h.advance(1500);
    expect(h.files.publishCount).toBe(before + 2);
    expect(targetAccounts()).toEqual(['A', 'B']);
    expect(h.openView()).toMatchObject({ saveState: 'saved', hasPendingChanges: false });
  });

  it('opening a non-SQLite file fails with not-astute', async () => {
    fs.writeFileSync(h.target, 'These are my notes, not a database. '.repeat(40));

    const error = await h.session.openFile(h.target).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DocumentError);
    expect(error).toMatchObject({ code: 'not-astute', message: "This isn't an Astute Money file." });
    expect(h.driver.openedPaths).toEqual([]);

    // At launch the same failure lands on the welcome screen with the message.
    await h.settings.set('lastFile', h.target);
    await h.session.start();
    expect(h.view()).toEqual({ kind: 'none', error: "This isn't an Astute Money file." });
  });

  it('opening a truncated Astute file fails with not-astute', async () => {
    await h.seedTarget();
    fs.writeFileSync(h.target, fs.readFileSync(h.target).subarray(0, 100));

    await expect(h.session.openFile(h.target)).rejects.toMatchObject({ code: 'not-astute' });
    expect(h.driver.openedPaths).toEqual([]);
    expect(h.view().kind).not.toBe('open');
  });

  it('opening a file with a newer schema fails with too-new', async () => {
    await h.seedTarget();
    await h.otherMac.edit(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);

    const error = await h.session.openFile(h.target).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DocumentError);
    expect(error).toMatchObject({ code: 'too-new' });
    expect(h.driver.openedPaths).toEqual([]);
  });

  it('opening cleans up stale temp files', async () => {
    await h.seedTarget();
    const age = (file: string, ms: number) => {
      const at = new Date(Date.now() - ms);
      fs.writeFileSync(file, 'half-copied');
      fs.utimesSync(file, at, at);
    };
    const stale = path.join(h.shareRoot, '.My Money.astute.tmp-old');
    const recent = path.join(h.shareRoot, '.My Money.astute.tmp-recent');
    age(stale, 10 * 60_000);
    age(recent, 60_000);

    await h.session.openFile(h.target);

    expect(fs.existsSync(stale)).toBe(false);
    expect(fs.existsSync(recent)).toBe(true);
    expect(h.openView()).toMatchObject({ mode: 'editable', saveState: 'saved', meta: { lastSavedBy: 'Other Mac' } });
    const funds = await h.session.db.select('SELECT name FROM net_worth_accounts WHERE is_emergency_fund = 1');
    expect(funds).toEqual([{ name: 'Emergency Fund' }]);
  });

  it('write-back reports a conflict when the target changed underneath', async () => {
    await openSeeded();
    await h.otherMac.edit("INSERT INTO net_worth_accounts (category, name, balance) VALUES ('assets', 'Theirs', 1)");
    await addAccount('Mine');
    const before = h.files.publishCount;

    await h.advance(1500);

    expect(h.view()).toEqual({
      kind: 'conflict',
      targetPath: h.target,
      otherComputer: 'Other Mac',
      otherSavedAt: HARNESS_START.toISOString(),
    });
    expect(h.files.publishCount).toBe(before);
    expect(targetAccounts()).toEqual(['Theirs']);
  });

  it('close flushes pending changes and removes the lock', async () => {
    await openSeeded();
    expect(fs.existsSync(lockPathFor(h.target))).toBe(true);
    await addAccount('Cash');

    expect(await h.session.close()).toEqual({ unsavedChanges: false });

    expect(targetAccounts()).toEqual(['Cash']);
    expect(fs.existsSync(lockPathFor(h.target))).toBe(false);
    expect(h.view()).toEqual({ kind: 'none', error: null });
  });

  it('close during a write-back waits for it and publishes the latest change', async () => {
    await openSeeded();
    const before = h.files.publishCount;
    const gate = h.gatePublish();

    await addAccount('A');
    await vi.advanceTimersByTimeAsync(1500);
    await gate.reached;
    await addAccount('B');
    const closing = h.session.close();
    gate.release();

    expect(await closing).toEqual({ unsavedChanges: false });
    expect(h.files.publishCount).toBe(before + 2);
    expect(targetAccounts()).toEqual(['A', 'B']);
    expect(fs.existsSync(lockPathFor(h.target))).toBe(false);
  });

  it('openFile records lastFile and recentFiles', async () => {
    await h.settings.set('recentFiles', ['/Volumes/Old/Old Money.astute', h.target]);

    await openSeeded();

    expect(await h.settings.get('lastFile')).toBe(h.target);
    expect(await h.settings.get('recentFiles')).toEqual([h.target, '/Volumes/Old/Old Money.astute']);
  });

  it('start with no lastFile shows none', async () => {
    expect(h.view()).toEqual({ kind: 'starting' });

    await h.session.start();

    expect(h.view()).toEqual({ kind: 'none', error: null });
  });
});
