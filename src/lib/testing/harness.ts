import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { get } from 'svelte/store';
import { vi } from 'vitest';
import type { DocumentInfo, SqlValue } from '../db/types';
import { applyInvariants } from '../document/invariants';
import { writeLock } from '../document/lock';
import { stampMeta } from '../document/meta';
import { migrate } from '../document/schema';
import { DocumentSession, type OpenView, type SessionView, type Timings } from '../document/session';
import { MemorySettings } from './memorySettings';
import { NodeDbDriver } from './nodeDriver';
import { NodeFileStore } from './nodeFileStore';

/** The fake clock starts here (local time), so conflict copies are named `… 2026-12-07 1432).astute`. */
export const HARNESS_START = new Date(2026, 11, 7, 14, 32);
const THIS_MAC = 'This Mac';
const OTHER_MAC = 'Other Mac';
const OTHER_INSTANCE = 'other-mac-instance';

export interface HarnessOptions {
  smbSource?: string | null;
  timings?: Partial<Timings>;
  /** The target's file name on the share (default `My Money.astute`). */
  fileName?: string;
}

export type Harness = ReturnType<typeof makeHarness>;

/**
 * A DocumentSession wired to real SQLite and real files in a temp dir: `<root>/share` plays the SMB share
 * and `<root>/working` the app's working directory. Fakes timers and Date; call `dispose()` afterwards.
 */
export function makeHarness(opts: HarnessOptions = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(HARNESS_START);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astute-session-'));
  const shareRoot = path.join(root, 'share');
  const workingDir = path.join(root, 'working');
  const scratch = path.join(root, 'scratch');
  fs.mkdirSync(shareRoot);
  fs.mkdirSync(scratch);
  const target = path.join(shareRoot, opts.fileName ?? 'My Money.astute');

  const driver = new NodeDbDriver();
  const files = new NodeFileStore({ shareRoot, smbSource: opts.smbSource });
  const settings = new MemorySettings();
  const session = new DocumentSession({
    driver,
    files,
    settings,
    workingDir,
    instanceId: 'this-mac-instance',
    computerName: THIS_MAC,
    timings: opts.timings,
  });

  let scratchCount = 0;
  const scratchFile = () => path.join(scratch, `${++scratchCount}.astute`);

  /** Another Mac: its own driver and file store, so it can always reach the share and isn't counted. */
  const otherFiles = new NodeFileStore({ shareRoot });
  async function publishAsOtherMac(edit: (db: NodeDbDriver) => Promise<void>, from?: string): Promise<void> {
    const copy = scratchFile();
    if (from) await otherFiles.copy(from, copy);
    const db = new NodeDbDriver();
    await db.open(copy, { readOnly: false });
    try {
      await edit(db);
      await stampMeta(db, OTHER_MAC, new Date(Date.now()).toISOString());
    } finally {
      await db.close();
    }
    await otherFiles.publish(copy, target, OTHER_INSTANCE);
    fs.rmSync(copy, { force: true });
  }

  const otherMac = {
    /** Copies the target, runs one SQL statement on it, stamps it as `Other Mac` and publishes it back. */
    edit(sql: string): Promise<void> {
      return publishAsOtherMac(async (db) => {
        await db.execute(sql);
      }, target);
    },
    /** Writes a lock for `Other Mac` with the given heartbeat (default: now on the fake clock). */
    holdLock(heartbeatAt: number = Date.now()): Promise<void> {
      return writeLock(otherFiles, target, { computer: OTHER_MAC, instanceId: OTHER_INSTANCE, heartbeatAt });
    },
  };

  /** Puts a new Astute file on the share, as if the other Mac had created it. */
  function seedTarget(): Promise<void> {
    return publishAsOtherMac(async (db) => {
      await migrate(db);
      await applyInvariants(db);
    });
  }

  /** Copies a file off the share so tests can read it without touching the share path. */
  function probe(file: string = target): string {
    const copy = scratchFile();
    fs.copyFileSync(file, copy);
    return copy;
  }

  /** Runs a query on a scratch copy of any file (a conflict copy, a Save As target, a working copy). */
  function fileRows<T = Record<string, SqlValue>>(file: string, sql: string, params: SqlValue[] = []): T[] {
    const copy = probe(file);
    const db = new Database(copy, { readonly: true });
    try {
      return db.prepare(sql).all(...params) as T[];
    } finally {
      db.close();
      fs.rmSync(copy, { force: true });
    }
  }

  function targetRows<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T[] {
    return fileRows<T>(target, sql, params);
  }

  async function inspectTarget(): Promise<DocumentInfo> {
    const copy = probe();
    try {
      return await new NodeDbDriver().inspect(copy);
    } finally {
      fs.rmSync(copy, { force: true });
    }
  }

  /**
   * Leaves the local file `db` as if the app died mid-transaction (one that deletes every account): part of the
   * transaction already written into it, and a hot rollback journal beside it holding what that replaced.
   * Done on a scratch copy whose transaction is still open, with a page cache small enough that SQLite has
   * to spill into the file, then copied back over `db` with its journal.
   */
  function crashMidTransaction(db: string): void {
    const copy = scratchFile();
    fs.copyFileSync(db, copy);
    const conn = new Database(copy);
    try {
      conn.pragma('cache_size = 10');
      conn.exec('BEGIN');
      conn.exec('DELETE FROM net_worth_accounts');
      conn.exec(`CREATE TABLE filler (x);
        INSERT INTO filler WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500)
        SELECT randomblob(1000) FROM n`);
      fs.copyFileSync(`${copy}-journal`, `${db}-journal`);
      fs.copyFileSync(copy, db);
    } finally {
      conn.close();
      fs.rmSync(copy, { force: true });
    }
  }

  /** Holds the session's next publish until `release()`; `reached` resolves when the publish starts. */
  function gatePublish(): { reached: Promise<void>; release: () => void } {
    let release!: () => void;
    let reach!: () => void;
    const opened = new Promise<void>((resolve) => (release = resolve));
    const reached = new Promise<void>((resolve) => (reach = resolve));
    files.publish = async (snapshot, publishTarget, instanceId) => {
      Reflect.deleteProperty(files, 'publish');
      reach();
      await opened;
      return NodeFileStore.prototype.publish.call(files, snapshot, publishTarget, instanceId);
    };
    return { reached, release };
  }

  const view = (): SessionView => get(session.view);

  function openView(): OpenView {
    const v = view();
    if (v.kind !== 'open') throw new Error(`expected an open view, got ${v.kind}`);
    return v;
  }

  /** Advances the fake clock, then waits for the session's queued work to finish. */
  async function advance(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    await session.settled();
  }

  async function dispose(): Promise<void> {
    await session.settled();
    await driver.close();
    vi.useRealTimers();
    fs.rmSync(root, { recursive: true, force: true });
  }

  return {
    session,
    driver,
    files,
    settings,
    shareRoot,
    workingDir,
    target,
    otherMac,
    seedTarget,
    fileRows,
    targetRows,
    inspectTarget,
    crashMidTransaction,
    gatePublish,
    view,
    openView,
    advance,
    dispose,
  };
}
