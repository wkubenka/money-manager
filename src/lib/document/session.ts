import { readonly, writable, type Readable, type Writable } from 'svelte/store';
import { addRecent } from '../app/recentFiles';
import type { Db, DbDriver, DocumentInfo, DocumentMeta, SqlValue } from '../db/types';
import type { FileStat, FileStore } from '../files/types';
import type { SettingsStore } from '../settings/types';
import { DocumentError, ReadOnlyError } from './errors';
import { applyInvariants } from './invariants';
import { readLock, removeLock, writeLock, type LockInfo } from './lock';
import { readMeta, stampMeta } from './meta';
import { fileLabel, serverLabel } from './naming';
import { APPLICATION_ID, SCHEMA_VERSION, migrate } from './schema';
import { isChanged, pathsFor, saveRecord, workingIdFor, type Baseline, type WorkingCopyRecord } from './workingCopy';

export const DEFAULT_TIMINGS = {
  debounceMs: 1500,
  heartbeatMs: 45_000,
  lockStaleMs: 180_000,
  idleMs: 900_000,
  pollMs: 15_000,
  reconnectWaitMs: 8_000,
};
export type Timings = typeof DEFAULT_TIMINGS;

export type SaveState = 'saved' | 'pending' | 'saving' | 'offline';

export type SessionView =
  | { kind: 'starting' }
  | { kind: 'none'; error: string | null }
  | { kind: 'unreachable'; targetPath: string; server: string | null }
  | { kind: 'lockWarning'; targetPath: string; lock: LockInfo }
  | { kind: 'conflict'; targetPath: string; otherComputer: string | null; otherSavedAt: string | null }
  | {
      kind: 'open';
      targetPath: string;
      mode: 'editable' | 'readOnly';
      readOnlyReason: 'unreachable' | 'openElsewhere' | null;
      saveState: SaveState;
      meta: DocumentMeta;
      hasPendingChanges: boolean;
      server: string | null;
      notice: string | null;
      version: number;
    };

export interface SessionDeps {
  driver: DbDriver;
  files: FileStore;
  settings: SettingsStore;
  workingDir: string;
  instanceId: string;
  computerName: string;
  now?: () => number;
  timings?: Partial<Timings>;
}

export interface OpenOptions {
  ignoreLock?: boolean;
  readOnly?: boolean;
}

type OpenView = Extract<SessionView, { kind: 'open' }>;
type WorkingPaths = ReturnType<typeof pathsFor>;

/** The document whose working copy the driver has open. */
interface OpenDoc {
  target: string;
  paths: WorkingPaths;
  record: WorkingCopyRecord;
}

/** Leftover share temps older than this come from dropped connections, not a publish in progress. */
const STALE_TEMP_MS = 5 * 60_000;
/** Copying the target in is retried while its stat changes underneath. */
const COPY_TRIES = 3;

const noop = () => {};
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * One open `.astute` document. SQLite only ever opens the local working copy; the target on the share is
 * copied in, and every change is written back as a `VACUUM INTO` snapshot published atomically over it.
 * Public methods and timer callbacks run one at a time through a promise queue.
 */
export class DocumentSession {
  readonly view: Readable<SessionView>;
  /** The open document for features: selects pass through; writes need an open, editable document. */
  readonly db: Db;

  private readonly deps: SessionDeps;
  private readonly timings: Timings;
  private readonly now: () => number;
  private readonly viewStore: Writable<SessionView>;
  private current: SessionView = { kind: 'starting' };
  private doc: OpenDoc | null = null;
  private closing = false;
  private version = 0;
  private changeSeq = 0;
  private readonly inFlightWrites = new Set<Promise<unknown>>();
  private queue: Promise<void> = Promise.resolve();
  private recordWrites: Promise<void> = Promise.resolve();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(deps: SessionDeps) {
    this.deps = deps;
    this.timings = { ...DEFAULT_TIMINGS, ...deps.timings };
    this.now = deps.now ?? (() => Date.now());
    this.viewStore = writable<SessionView>(this.current);
    this.view = readonly(this.viewStore);
    this.db = this.guardedDb();
  }

  /** Reopens the last file, or shows the welcome screen (with the error if the last file can't be opened). */
  start(): Promise<void> {
    return this.enqueue(async () => {
      const lastFile = await this.deps.settings.get<string | null>('lastFile');
      if (!lastFile) return this.setView({ kind: 'none', error: null });
      try {
        await this.openDocument(lastFile, {});
      } catch (e) {
        this.setView({ kind: 'none', error: errorMessage(e) });
      }
    });
  }

  createFile(target: string): Promise<void> {
    return this.enqueue(() => this.createDocument(target));
  }

  /** Rejects with `DocumentError` for a file that isn't Astute or is too new; the open document is then untouched. */
  openFile(target: string, opts: OpenOptions = {}): Promise<void> {
    return this.enqueue(() => this.openDocument(target, opts));
  }

  flush(): Promise<void> {
    return this.enqueue(() => this.writeBack());
  }

  close(): Promise<{ unsavedChanges: boolean }> {
    return this.enqueue(async () => {
      const unsavedChanges = await this.closeDocument();
      this.setView({ kind: 'none', error: null });
      return { unsavedChanges };
    });
  }

  /** Resolves once the queue is empty, including work queued while waiting. */
  async settled(): Promise<void> {
    let tail: Promise<void>;
    do {
      tail = this.queue;
      await tail;
    } while (tail !== this.queue);
  }

  // Queue. Only public entry points and timer callbacks enqueue; queued work calls the private helpers.

  private enqueue<T>(op: () => Promise<T>): Promise<T> {
    const result = this.queue.then(op);
    this.queue = result.then(noop, noop);
    return result;
  }

  private runFromTimer(op: () => Promise<void>): void {
    this.enqueue(op).catch((e: unknown) => console.error('Astute Money:', e));
  }

  // Guarded db and change tracking.

  private guardedDb(): Db {
    const { driver } = this.deps;
    return {
      select<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]) {
        return driver.select<T>(sql, params);
      },
      execute: (sql, params) => this.guardedWrite(() => driver.execute(sql, params)),
      transaction: (statements) => this.guardedWrite(() => driver.transaction(statements)),
    };
  }

  private async guardedWrite<T>(write: () => Promise<T>): Promise<T> {
    if (!this.acceptsWrites()) throw new ReadOnlyError();
    const op = write().then(async (result) => {
      await this.markDirty();
      return result;
    });
    this.inFlightWrites.add(op);
    try {
      return await op;
    } finally {
      this.inFlightWrites.delete(op);
    }
  }

  private acceptsWrites(): boolean {
    return this.doc !== null && !this.closing && this.isEditable();
  }

  private isEditable(): boolean {
    return this.current.kind === 'open' && this.current.mode === 'editable';
  }

  /** The working copy changed: count it, mark it pending (saved to the record the first time) and debounce. */
  private async markDirty(): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    this.changeSeq++;
    this.scheduleWriteBack();
    if (doc.record.pending) return;
    doc.record = { ...doc.record, pending: true };
    this.updateView(doc, { saveState: 'pending', hasPendingChanges: true });
    await this.persistRecord(doc);
  }

  private scheduleWriteBack(): void {
    this.clearDebounce();
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.runFromTimer(() => this.writeBack());
    }, this.timings.debounceMs);
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    this.debounceTimer = null;
  }

  // Opening and creating.

  private async openDocument(target: string, _opts: OpenOptions): Promise<void> {
    // Flush first, so reopening the current file copies in its latest save rather than the one before.
    await this.writeBack();
    const paths = await this.workingPaths(target);
    await this.deps.files.cleanupTemps(target, STALE_TEMP_MS);
    // Lock check goes here (opts.ignoreLock, opts.readOnly). A pending working copy will be opened as-is
    // rather than replaced by the target.
    const baseline = await this.copyTargetIn(target, paths.theirs);
    const info = await this.validate(paths.theirs);
    await this.replaceDocument(async () => {
      await this.deps.files.copy(paths.theirs, paths.db);
      const invariantsChanged = await this.prepareWorkingCopy(paths.db);
      await this.activate(await this.newDoc(target, paths, baseline, false));
      if (info.userVersion < SCHEMA_VERSION || invariantsChanged) await this.markDirty();
    });
  }

  private async createDocument(target: string): Promise<void> {
    const paths = await this.workingPaths(target);
    await this.replaceDocument(async () => {
      await this.deps.files.remove(paths.db);
      await this.prepareWorkingCopy(paths.db);
      const doc = await this.newDoc(target, paths, null, true);
      if ((await this.publishChanges(doc)) !== 'saved') throw new DocumentError('save-failed');
      await this.activate(doc);
    });
  }

  /** Closes the current document, then runs `open`; if that fails, falls back to the welcome screen. */
  private async replaceDocument(open: () => Promise<void>): Promise<void> {
    await this.closeDocument();
    try {
      await open();
    } catch (e) {
      this.stopTimers();
      this.doc = null;
      await this.deps.driver.close().catch(noop);
      this.setView({ kind: 'none', error: errorMessage(e) });
      throw e;
    }
  }

  private async workingPaths(target: string): Promise<WorkingPaths> {
    await this.deps.files.ensureDir(this.deps.workingDir);
    return pathsFor(this.deps.workingDir, await workingIdFor(target));
  }

  /**
   * Copies the target to a local file, retrying while its stat changes underneath. Returns the stat from
   * before the last copy: if the target still changed mid-copy, that baseline makes the next check see the
   * change, so the other Mac's save is never silently overwritten.
   */
  private async copyTargetIn(target: string, dest: string): Promise<FileStat> {
    let before: FileStat | null = null;
    for (let attempt = 1; attempt <= COPY_TRIES; attempt++) {
      before = await this.statTarget(target);
      await this.deps.files.copy(target, dest);
      const after = await this.statTarget(target);
      if (before && after && !isChanged(after, before)) break;
    }
    if (!before) throw new Error(`Couldn't read ${fileLabel(target)}.`);
    return before;
  }

  /** Inspects a local copy: anything unreadable or foreign is not-astute; a newer schema is too-new. */
  private async validate(localCopy: string): Promise<DocumentInfo> {
    let info: DocumentInfo;
    try {
      info = await this.deps.driver.inspect(localCopy);
    } catch {
      throw new DocumentError('not-astute');
    }
    if (info.applicationId !== APPLICATION_ID) throw new DocumentError('not-astute');
    if (info.userVersion > SCHEMA_VERSION) throw new DocumentError('too-new');
    return info;
  }

  /** Opens the working copy, migrates it and applies invariants; returns whether the invariants changed rows. */
  private async prepareWorkingCopy(dbPath: string): Promise<boolean> {
    const { driver } = this.deps;
    await driver.open(dbPath, { readOnly: false });
    await migrate(driver);
    const before = await this.totalChanges();
    await applyInvariants(driver);
    return (await this.totalChanges()) > before;
  }

  private async totalChanges(): Promise<number> {
    const [row] = await this.deps.driver.select<{ n: number }>('SELECT total_changes() AS n');
    return row?.n ?? 0;
  }

  private async newDoc(target: string, paths: WorkingPaths, baseline: Baseline | null, pending: boolean) {
    const smbSource = await this.deps.files.volumeSmbSource(target).catch(() => null);
    const doc: OpenDoc = { target, paths, record: { targetPath: target, baseline, pending, smbSource } };
    await this.persistRecord(doc);
    return doc;
  }

  /** Takes the lock, starts the timers, remembers the file and shows it open and editable. */
  private async activate(doc: OpenDoc): Promise<void> {
    await this.writeOurLock(doc.target);
    this.startTimers();
    await this.rememberFile(doc.target);
    const meta = await readMeta(this.deps.driver);
    this.doc = doc;
    this.setView({
      kind: 'open',
      targetPath: doc.target,
      mode: 'editable',
      readOnlyReason: null,
      meta,
      server: serverLabel(doc.record.smbSource),
      notice: null,
      version: this.version,
      ...this.saveFields(doc),
    });
  }

  private async rememberFile(target: string): Promise<void> {
    const { settings } = this.deps;
    const recent = (await settings.get<string[]>('recentFiles')) ?? [];
    await settings.set('lastFile', target);
    await settings.set('recentFiles', addRecent(recent, target));
  }

  // Write-back.

  /** Debounce or flush: publishes pending changes, or goes offline or shows the conflict. */
  private async writeBack(): Promise<void> {
    const doc = this.doc;
    if (!doc || !doc.record.pending || !this.isEditable()) return;
    this.clearDebounce();
    const result = await this.publishChanges(doc);
    if (result === 'unreachable') this.goOffline(doc);
    else if (result === 'changed') await this.showConflict(doc);
  }

  /** Checks the target against the baseline, then stamps, snapshots and publishes the working copy. */
  private async publishChanges(doc: OpenDoc): Promise<'saved' | 'unreachable' | 'changed'> {
    const { driver, files } = this.deps;
    if (doc.record.baseline !== null) {
      const stat = await this.statTarget(doc.target);
      if (stat === null) return 'unreachable';
      if (isChanged(stat, doc.record.baseline)) return 'changed';
    }
    const seq = this.changeSeq;
    this.updateView(doc, { saveState: 'saving' });
    await stampMeta(driver, this.deps.computerName, new Date(this.now()).toISOString());
    await files.remove(doc.paths.snapshot);
    await driver.vacuumInto(doc.paths.snapshot);
    let published: FileStat;
    try {
      published = await files.publish(doc.paths.snapshot, doc.target, this.deps.instanceId);
    } catch {
      return 'unreachable';
    }
    // A change that landed after `seq` was captured may be missing from the snapshot: keep it pending.
    doc.record = { ...doc.record, baseline: published, pending: this.changeSeq !== seq };
    await this.persistRecord(doc);
    this.updateView(doc, { meta: await readMeta(driver), ...this.saveFields(doc) });
    return 'saved';
  }

  /** The server can't be reached: the changes stay pending in the working copy and the document goes read-only. */
  private goOffline(doc: OpenDoc): void {
    this.updateView(doc, {
      mode: 'readOnly',
      readOnlyReason: 'unreachable',
      saveState: 'offline',
      hasPendingChanges: doc.record.pending,
    });
  }

  /** The target changed since our baseline while we have changes: stop autosaving and ask. */
  private async showConflict(doc: OpenDoc): Promise<void> {
    let theirs: DocumentInfo | null = null;
    try {
      await this.deps.files.copy(doc.target, doc.paths.theirs);
      theirs = await this.deps.driver.inspect(doc.paths.theirs);
    } catch {
      // Unknown author; the conflict still stands.
    }
    this.setView({
      kind: 'conflict',
      targetPath: doc.target,
      otherComputer: theirs?.meta?.lastSavedBy ?? null,
      otherSavedAt: theirs?.meta?.lastSavedAt ?? null,
    });
  }

  // Closing.

  /** Stops the timers, writes back what it can, releases the lock and closes the driver. Returns whether changes are still pending. */
  private async closeDocument(): Promise<boolean> {
    const doc = this.doc;
    this.closing = true;
    try {
      // Writes already under way finish first (their markDirty may restart the debounce, so stop timers after).
      await Promise.allSettled([...this.inFlightWrites]);
      this.stopTimers();
      if (!doc) return false;
      try {
        await this.writeBack();
      } catch (e) {
        console.error('Astute Money: the final write-back failed; changes stay in the working copy.', e);
      }
      await this.releaseLock(doc.target);
      await this.deps.driver.close();
      return doc.record.pending;
    } finally {
      this.doc = null;
      this.closing = false;
    }
  }

  /** Removes the lock if it is still ours. Errors are ignored: a lock left behind goes stale. */
  private async releaseLock(target: string): Promise<void> {
    try {
      const lock = await readLock(this.deps.files, target);
      if (lock?.instanceId === this.deps.instanceId) await removeLock(this.deps.files, target);
    } catch {
      // The server may be gone.
    }
  }

  // Timers.

  private startTimers(): void {
    this.heartbeatTimer ??= setInterval(() => this.runFromTimer(() => this.heartbeat()), this.timings.heartbeatMs);
    this.pollTimer ??= setInterval(() => this.runFromTimer(() => this.poll()), this.timings.pollMs);
  }

  private stopTimers(): void {
    this.clearDebounce();
    if (this.heartbeatTimer !== null) clearInterval(this.heartbeatTimer);
    if (this.pollTimer !== null) clearInterval(this.pollTimer);
    this.heartbeatTimer = null;
    this.pollTimer = null;
  }

  /** Keeps our lock fresh. A failure (server gone) just lets the lock age. */
  private async heartbeat(): Promise<void> {
    if (this.doc) await this.writeOurLock(this.doc.target).catch(noop);
  }

  /** Periodic tick: watching for the other Mac's saves and idle release hook in here. */
  private async poll(): Promise<void> {}

  // Small helpers.

  private writeOurLock(target: string): Promise<void> {
    const { computerName: computer, instanceId } = this.deps;
    return writeLock(this.deps.files, target, { computer, instanceId, heartbeatAt: this.now() });
  }

  /** `null` when the target is missing or the server can't be reached. */
  private async statTarget(target: string): Promise<FileStat | null> {
    try {
      return await this.deps.files.stat(target);
    } catch {
      return null;
    }
  }

  /** Writes are chained, and each one saves the record as it is when it runs, so the file ends up current. */
  private persistRecord(doc: OpenDoc): Promise<void> {
    const write = this.recordWrites.then(() => saveRecord(this.deps.files, doc.paths.record, doc.record));
    this.recordWrites = write.catch(noop);
    return write;
  }

  private saveFields(doc: OpenDoc): Pick<OpenView, 'saveState' | 'hasPendingChanges'> {
    const pending = doc.record.pending;
    return { saveState: pending ? 'pending' : 'saved', hasPendingChanges: pending };
  }

  private setView(view: SessionView): void {
    this.current = view;
    this.viewStore.set(view);
  }

  /** Patches the open view, if it still shows this document. */
  private updateView(doc: OpenDoc, patch: Partial<Omit<OpenView, 'kind'>>): void {
    if (doc !== this.doc || this.current.kind !== 'open') return;
    this.setView({ ...this.current, ...patch });
  }
}
