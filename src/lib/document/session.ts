import { readonly, writable, type Readable, type Writable } from 'svelte/store';
import { addRecent } from '../app/recentFiles';
import type { Db, DocumentInfo, SqlValue } from '../db/types';
import type { FileStat } from '../files/types';
import { DocumentError, ReadOnlyError } from './errors';
import { applyInvariants } from './invariants';
import { isForeignFreshLock, readLock, removeLock, writeLock, type LockInfo } from './lock';
import { readMeta, stampMeta } from './meta';
import { fileLabel, serverLabel } from './naming';
import { APPLICATION_ID, SCHEMA_VERSION, migrate } from './schema';
import {
  DEFAULT_TIMINGS,
  type OpenOptions,
  type OpenView,
  type SessionDeps,
  type SessionView,
  type Timings,
} from './sessionTypes';
import { isChanged, pathsFor, saveRecord, workingIdFor, type Baseline, type WorkingCopyRecord } from './workingCopy';

export { DEFAULT_TIMINGS } from './sessionTypes';
export type { OpenOptions, OpenView, SaveState, SessionDeps, SessionView, Timings } from './sessionTypes';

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
 * A lock file next to the target tells the other Mac the file is open here; the target is watched for the
 * other Mac's saves, and the lock is let go while this Mac is idle.
 * Public methods and timer callbacks run one at a time through a promise queue.
 */
export class DocumentSession {
  readonly view: Readable<SessionView>;
  /** The open document for features: calls wait out a reload or idle resume; writes need it open and editable. */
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
  /** Our lock is on the share (taken on an editable open; let go while idle and on close). */
  private lockHeld = false;
  /** The lock was let go for idleness and no resume has been asked for yet. */
  private idleReleased = false;
  private lastActivity = 0;
  /** A reload or idle resume in progress: db calls wait for it, since it may swap the working copy. */
  private barrier: Promise<void> | null = null;
  /** What the lock warning covers, so Cancel can go back to it while its document is still open. */
  private viewBehindWarning: SessionView | null = null;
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

  /**
   * Rejects with `DocumentError` for a file that isn't Astute or is too new; the open document is then untouched.
   * If the other Mac holds the file, it shows the lock warning instead, again leaving the open document alone.
   */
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

  /** Compares the target with what was loaded (on window focus; the poll does the same). */
  checkForChanges(): Promise<void> {
    return this.enqueue(() => this.checkTarget());
  }

  /** The user is here. After an idle release this re-checks the file and retakes the lock; writes wait for it. */
  noteActivity(): void {
    this.lastActivity = this.now();
    if (!this.idleReleased) return;
    this.idleReleased = false;
    this.raiseBarrier(this.runInBackground(() => this.resume()));
  }

  /** Back to the document that is still open (the warning was for another file), else the welcome screen. */
  cancelLockWarning(): void {
    if (this.current.kind !== 'lockWarning') return;
    const doc = this.doc;
    const behind = this.viewBehindWarning;
    this.viewBehindWarning = null;
    if (!doc || !behind) return this.setView({ kind: 'none', error: null });
    this.setView(behind);
    // A write that was in flight when the warning went up couldn't update the view or be written back.
    if (this.isEditable() && doc.record.pending) {
      this.updateView(doc, this.saveFields(doc));
      this.scheduleWriteBack();
    }
  }

  dismissNotice(): void {
    if (this.doc) this.updateView(this.doc, { notice: null });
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

  /** Queues work nobody awaits (timers, activity). Unexpected errors are logged; the result never rejects. */
  private runInBackground(op: () => Promise<void>): Promise<void> {
    return this.enqueue(op).catch((e: unknown) => console.error('Astute Money:', e));
  }

  /** Holds db calls until `work` is done. Holds stack: a new one also waits for the one before. */
  private raiseBarrier(work: Promise<void>): void {
    const barrier: Promise<void> = Promise.allSettled([this.barrier, work]).then(() => {
      if (this.barrier === barrier) this.barrier = null;
    });
    this.barrier = barrier;
  }

  private async passBarrier(): Promise<void> {
    while (this.barrier) await this.barrier;
  }

  // Guarded db and change tracking.

  private guardedDb(): Db {
    const { driver } = this.deps;
    return {
      select: async <T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]> => {
        if (this.barrier) await this.passBarrier();
        return driver.select<T>(sql, params);
      },
      execute: (sql, params) => this.guardedWrite(() => driver.execute(sql, params)),
      transaction: (statements) => this.guardedWrite(() => driver.transaction(statements)),
    };
  }

  private async guardedWrite<T>(write: () => Promise<T>): Promise<T> {
    // A write is activity too: after an idle release it retakes the file first.
    if (this.idleReleased) this.noteActivity();
    // Counted as in flight only after the wait, so a close queued ahead of a resume can't deadlock on it.
    if (this.barrier) await this.passBarrier();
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
      void this.runInBackground(() => this.writeBack());
    }, this.timings.debounceMs);
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    this.debounceTimer = null;
  }

  // Opening and creating.

  /**
   * Opens the target editable, unless the other Mac has it: then it shows the lock warning and the current
   * document stays as it is. `readOnly` opens a fresh copy without taking the lock; `ignoreLock` takes it anyway.
   */
  private async openDocument(target: string, opts: OpenOptions): Promise<void> {
    // Flush first, so reopening the current file copies in its latest save rather than the one before.
    await this.writeBack();
    const paths = await this.workingPaths(target);
    await this.deps.files.cleanupTemps(target, STALE_TEMP_MS);
    if (!opts.readOnly && !opts.ignoreLock) {
      const lock = await this.foreignLock(target);
      if (lock) return this.showLockWarning(target, lock);
    }
    // A pending working copy will be opened as-is rather than replaced by the target (read-only opens too).
    const baseline = await this.copyTargetIn(target, paths.theirs);
    const info = await this.validate(paths.theirs);
    const editable = !opts.readOnly;
    await this.replaceDocument(target, async () => {
      await this.deps.files.copy(paths.theirs, paths.db);
      const invariantsChanged = await this.prepareWorkingCopy(paths.db);
      await this.activate(await this.newDoc(target, paths, baseline, false), editable);
      if (editable && (info.userVersion < SCHEMA_VERSION || invariantsChanged)) await this.markDirty();
    });
  }

  private async createDocument(target: string): Promise<void> {
    const paths = await this.workingPaths(target);
    await this.replaceDocument(target, async () => {
      await this.deps.files.remove(paths.db);
      await this.prepareWorkingCopy(paths.db);
      const doc = await this.newDoc(target, paths, null, true);
      if ((await this.publishChanges(doc)) !== 'saved') throw new DocumentError('save-failed');
      await this.activate(doc);
    });
  }

  /** Closes the current document, then runs `open`; if that fails, falls back to the welcome screen. */
  private async replaceDocument(target: string, open: () => Promise<void>): Promise<void> {
    await this.closeDocument();
    try {
      await open();
    } catch (e) {
      await this.abandon(target, e);
      throw e;
    }
  }

  /** Opening or reloading failed after the old working copy was let go: drop the document and show the error. */
  private async abandon(target: string, e: unknown): Promise<void> {
    this.stopTimers();
    this.doc = null;
    if (this.lockHeld) await this.releaseLock(target);
    this.lockHeld = false;
    this.idleReleased = false;
    await this.deps.driver.close().catch(noop);
    this.setView({ kind: 'none', error: errorMessage(e) });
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

  /**
   * Starts the timers, remembers the file and shows it open. Editable takes the lock; read-only is the
   * answer to the lock warning, so it leaves the other Mac's lock alone.
   */
  private async activate(doc: OpenDoc, editable = true): Promise<void> {
    if (editable) await this.takeLock(doc.target);
    this.startTimers(editable);
    await this.rememberFile(doc.target);
    const meta = await readMeta(this.deps.driver);
    this.doc = doc;
    this.lastActivity = this.now();
    this.setView({
      kind: 'open',
      targetPath: doc.target,
      mode: editable ? 'editable' : 'readOnly',
      readOnlyReason: editable ? null : 'openElsewhere',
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
      this.lockHeld = false;
      this.idleReleased = false;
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

  // The other Mac: lock, watching the target, idle release.

  /**
   * The other Mac's fresh lock on the target, or null. A fresh lock from this computer is left over from before
   * a relaunch (one instance per Mac), so it doesn't count.
   */
  private async foreignLock(target: string): Promise<LockInfo | null> {
    const lock = await readLock(this.deps.files, target);
    const { instanceId, computerName } = this.deps;
    const fresh = isForeignFreshLock(lock, instanceId, this.now(), this.timings.lockStaleMs);
    return fresh && lock?.computer !== computerName ? lock : null;
  }

  private showLockWarning(targetPath: string, lock: LockInfo): void {
    // A warning for yet another file (from the File menu) still covers the same document.
    if (this.current.kind !== 'lockWarning') this.viewBehindWarning = this.doc ? this.current : null;
    this.setView({ kind: 'lockWarning', targetPath, lock });
  }

  private async takeLock(target: string): Promise<void> {
    await this.writeOurLock(target);
    this.lockHeld = true;
  }

  /** Editable with the lock held, or read-only because the other Mac has it: the target's saves are followed. */
  private isWatching(): boolean {
    const v = this.current;
    if (v.kind !== 'open') return false;
    return v.mode === 'editable' ? this.lockHeld : v.readOnlyReason === 'openElsewhere';
  }

  /** Compares the target with the baseline and follows it if it changed. */
  private async checkTarget(): Promise<void> {
    const doc = this.doc;
    if (!doc || !this.isWatching()) return;
    const stat = await this.statTarget(doc.target);
    if (stat === null) return this.goOffline(doc);
    if (isChanged(stat, doc.record.baseline)) await this.followTarget(doc);
  }

  /** The target changed: with pending changes it's a conflict; with nothing pending or in flight, reload. */
  private async followTarget(doc: OpenDoc): Promise<void> {
    if (doc.record.pending) return this.showConflict(doc);
    // A write in flight will mark the document pending, and its write-back will find the change.
    if (this.inFlightWrites.size > 0) return;
    const reload = this.reload(doc);
    this.raiseBarrier(reload);
    await reload;
  }

  /**
   * Replaces the working copy with the target's latest save. Nothing is pending and db calls wait behind the
   * caller's barrier. The baseline is the stat that matched the copy. A target that can't be copied takes the
   * document offline; one that can't be opened (or a local failure) closes it with the error.
   */
  private async reload(doc: OpenDoc): Promise<void> {
    const { driver, files, computerName } = this.deps;
    let baseline: FileStat;
    try {
      baseline = await this.copyTargetIn(doc.target, doc.paths.theirs);
    } catch {
      return this.goOffline(doc);
    }
    try {
      const info = await this.validate(doc.paths.theirs);
      await driver.close();
      await files.copy(doc.paths.theirs, doc.paths.db);
      const invariantsChanged = await this.prepareWorkingCopy(doc.paths.db);
      doc.record = { ...doc.record, baseline, pending: false };
      await this.persistRecord(doc);
      const meta = await readMeta(driver);
      const by = meta.lastSavedBy;
      this.version++;
      this.updateView(doc, {
        meta,
        version: this.version,
        ...this.saveFields(doc),
        ...(by && by !== computerName ? { notice: `Loaded changes from ${by}.` } : {}),
      });
      if (this.isEditable() && (info.userVersion < SCHEMA_VERSION || invariantsChanged)) await this.markDirty();
    } catch (e) {
      await this.abandon(doc.target, e);
    }
  }

  /** After `idleMs` without activity: write back, then let go of the lock so the other Mac can open the file. */
  private async releaseIfIdle(): Promise<void> {
    const doc = this.doc;
    const idle = () => this.now() - this.lastActivity >= this.timings.idleMs;
    if (!doc || !this.lockHeld || !this.isEditable() || !idle()) return;
    await Promise.allSettled([...this.inFlightWrites]);
    await this.writeBack();
    // Activity or a write during the flush means someone is here; offline or a conflict keeps things as they are.
    const busy = doc.record.pending || this.inFlightWrites.size > 0;
    if (doc !== this.doc || !this.isEditable() || !idle() || busy) return;
    // From here, a write asks for a resume and waits for it.
    this.lockHeld = false;
    this.idleReleased = true;
    this.stopHeartbeat();
    await this.releaseLock(doc.target);
  }

  /**
   * Activity after an idle release: re-check the target, then retake the lock. If the other Mac took the file
   * meanwhile, the document closes behind the lock warning. Db calls wait behind `noteActivity`'s barrier.
   */
  private async resume(): Promise<void> {
    const doc = this.doc;
    if (!doc || !this.isEditable()) return;
    try {
      const stat = await this.statTarget(doc.target);
      if (stat === null) return this.goOffline(doc);
      const lock = await this.foreignLock(doc.target);
      if (lock) {
        await this.closeDocument();
        return this.showLockWarning(doc.target, lock);
      }
      if (isChanged(stat, doc.record.baseline)) await this.followTarget(doc);
      if (doc !== this.doc || !this.isEditable()) return;
      await this.takeLock(doc.target);
      this.startHeartbeat();
    } catch {
      this.goOffline(doc);
    }
  }

  // Timers.

  private startTimers(heartbeat: boolean): void {
    if (heartbeat) this.startHeartbeat();
    this.pollTimer ??= setInterval(() => void this.runInBackground(() => this.poll()), this.timings.pollMs);
  }

  private startHeartbeat(): void {
    this.heartbeatTimer ??= setInterval(
      () => void this.runInBackground(() => this.heartbeat()),
      this.timings.heartbeatMs,
    );
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private stopTimers(): void {
    this.clearDebounce();
    this.stopHeartbeat();
    if (this.pollTimer !== null) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  /**
   * Keeps our lock fresh while we hold it (also behind a lock warning or conflict screen), but never takes it
   * back from another instance whose lock is fresh. A failure (server gone) just lets the lock age.
   */
  private async heartbeat(): Promise<void> {
    const doc = this.doc;
    if (!doc || !this.lockHeld) return;
    try {
      const lock = await readLock(this.deps.files, doc.target);
      if (isForeignFreshLock(lock, this.deps.instanceId, this.now(), this.timings.lockStaleMs)) return;
      await this.writeOurLock(doc.target);
    } catch {
      // The server may be gone.
    }
  }

  /** Periodic tick: picks up the other Mac's saves, then lets go of the file if this Mac is idle. */
  private async poll(): Promise<void> {
    await this.checkTarget();
    await this.releaseIfIdle();
  }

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
