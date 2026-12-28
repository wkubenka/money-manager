import { readonly, writable, type Readable, type Writable } from 'svelte/store';
import { addRecent, readRecentFiles } from '../app/recentFiles';
import { importBackup } from '../backup/importBackup';
import type { Backup } from '../backup/schema';
import type { Db, DocumentInfo, SqlValue } from '../db/types';
import type { FileStat } from '../files/types';
import { DocumentIo, type WorkingPaths } from './documentIo';
import { DocumentChangedError, DocumentError, ReadOnlyError } from './errors';
import { isForeignFreshLock, readLock, type LockInfo } from './lock';
import { readMeta } from './meta';
import { serverLabel } from './naming';
import { SCHEMA_VERSION } from './schema';
import {
  DEFAULT_TIMINGS,
  type OpenOptions,
  type OpenView,
  type SessionDeps,
  type SessionView,
  type Timings,
} from './sessionTypes';
import { isChanged, saveRecord, type Baseline, type WorkingCopyRecord } from './workingCopy';

export { DEFAULT_TIMINGS } from './sessionTypes';
export type { OpenOptions, OpenView, SaveState, SessionDeps, SessionView, Timings } from './sessionTypes';

/** The document whose working copy the driver has open. */
interface OpenDoc {
  /** Which document this is: kept by a reopen, reload or Save As; new for another file or a new file. */
  id: number;
  target: string;
  paths: WorkingPaths;
  record: WorkingCopyRecord;
}

/** The document a db call is for: its id, null for none (refused), or undefined for whatever is open. */
type CallFor = number | null | undefined;

/** How an open shows the document: editable, or read-only and why. */
type Access = Pick<OpenView, 'mode' | 'readOnlyReason' | 'lockedBy'>;
const EDITABLE: Access = { mode: 'editable', readOnlyReason: null, lockedBy: null };
const OFFLINE: Access = { mode: 'readOnly', readOnlyReason: 'unreachable', lockedBy: null };
const elsewhere = (lockedBy: string | null): Access => ({ mode: 'readOnly', readOnlyReason: 'openElsewhere', lockedBy });

/** `openFile`'s options, plus the reconnect poll's: a file the other Mac holds opens read-only instead of warning. */
interface OpenRequest extends OpenOptions {
  readOnlyIfLocked?: boolean;
}

/** Leftover share temps older than this come from dropped connections, not a publish in progress. */
export const STALE_TEMP_MS = 5 * 60_000;

const noop = () => {};
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * One open `.astute` document. SQLite only ever opens the local working copy; the target on the share is
 * copied in, and every change is written back as a `VACUUM INTO` snapshot published atomically over it.
 * A lock file next to the target tells the other Mac the file is open here; the target is watched for the
 * other Mac's saves, and the lock is let go while this Mac is idle. When the server can't be reached the
 * document goes read-only and changes wait in the working copy, which is never replaced while they do.
 * Public methods and timer callbacks run one at a time through a promise queue.
 */
export class DocumentSession {
  readonly view: Readable<SessionView>;
  /**
   * The open document: calls wait out a reload, idle resume or another file opening. One made for the document on
   * screen is refused with `DocumentChangedError` if another document opened (or it closed) meanwhile. Writes need
   * it open and editable. Pages and components use `pinnedDb()`, which also refuses calls made after a switch.
   */
  readonly db: Db;

  private readonly deps: SessionDeps;
  private readonly timings: Timings;
  private readonly now: () => number;
  private readonly io: DocumentIo;
  private readonly viewStore: Writable<SessionView>;
  private current: SessionView = { kind: 'starting' };
  private doc: OpenDoc | null = null;
  /** The last `OpenDoc.id` handed out. */
  private docIds = 0;
  /** The id of the document the open view shows; null while no document is showing. */
  private shownDocId: number | null = null;
  private closing = false;
  /** An update is about to relaunch the app (see `refuseOpens`). */
  private opensRefused = false;
  private version = 0;
  private changeSeq = 0;
  private readonly inFlightWrites = new Set<Promise<unknown>>();
  /** Our lock is on the share (taken on an editable open; let go while idle and on close). */
  private lockHeld = false;
  /** The lock was let go for idleness and no resume has been asked for yet. */
  private idleReleased = false;
  private lastActivity = 0;
  /**
   * A reload, idle resume, conflict resolution, Save As, open or close in progress: db calls wait for it (it may
   * swap or close the working copy).
   */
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
    this.io = new DocumentIo(deps, this.timings, this.now);
    this.viewStore = writable<SessionView>(this.current);
    this.view = readonly(this.viewStore);
    this.db = this.guardedDb(() => this.shownDocId ?? undefined);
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
    return this.enqueueOpen(() => this.createDocument(target));
  }

  /** Like `createFile`, but the new document is filled from a validated backup of the old app. */
  importBackupTo(target: string, backup: Backup): Promise<void> {
    return this.enqueueOpen(() => this.createDocument(target, (db) => importBackup(db, backup)));
  }

  /**
   * Rejects with `DocumentError` for a file that isn't Astute or is too new; the open document is then untouched
   * (unless it's this Mac's working copy of the file that fails: that's checked after the open document closes).
   * If the other Mac holds the file, it shows the lock warning instead, again leaving the open document alone.
   * A file that can't be reached opens its working copy read-only, or shows the unreachable screen.
   */
  openFile(target: string, opts: OpenOptions = {}): Promise<void> {
    return this.enqueueOpen(() => this.openDocument(target, opts));
  }

  /**
   * On, every later request to open, create or import a file rejects with `DocumentError('restarting')`. An update
   * turns it on before it closes the file and relaunches: the relaunch would kill a file opened in between with its
   * lock still on the share, and the new instance would take that lock for another Mac's. Opens already queued
   * run first, and the close that follows releases them.
   */
  refuseOpens(refuse: boolean): void {
    this.opensRefused = refuse;
  }

  /** Offline or on the unreachable screen: mounts the recorded share if needed, then opens the file again. */
  reconnect(): Promise<void> {
    return this.enqueue(async () => {
      const v = this.current;
      if (v.kind === 'unreachable' || (v.kind === 'open' && v.readOnlyReason === 'unreachable')) {
        await this.openDocument(v.targetPath, {});
      }
    });
  }

  /** Answers the conflict screen. Either way the version not chosen is kept as a conflict copy next to the file. */
  resolveConflict(choice: 'theirs' | 'mine'): Promise<void> {
    return this.enqueue(() => this.holding(this.resolve(choice)));
  }

  /**
   * Publishes the document to `target` and switches to it. Rejects with `DocumentError('save-failed')` while
   * changes can't be written back, since they would be left behind.
   */
  saveAs(target: string): Promise<void> {
    return this.enqueue(() => this.holding(this.saveDocumentAs(target)));
  }

  flush(): Promise<void> {
    return this.enqueue(() => this.writeBack());
  }

  close(): Promise<{ unsavedChanges: boolean }> {
    return this.enqueue(async () => {
      const unsavedChanges = await this.holding(this.closeDocument());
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

  /** The lock was let go for idleness, and nothing has asked for it back: a write now would retake it. */
  isIdle(): boolean {
    return this.idleReleased;
  }

  /** Makes every page load its data again, as after a reload. Does nothing while no document is showing. */
  refreshPages(): void {
    if (!this.doc || this.current.kind !== 'open') return;
    this.version++;
    this.updateView(this.doc, { version: this.version });
  }

  /** Back to the document that is still open (the warning was for another file), else the welcome screen. */
  cancelLockWarning(): void {
    if (this.current.kind !== 'lockWarning') return;
    const doc = this.doc;
    const behind = this.viewBehindWarning;
    this.viewBehindWarning = null;
    if (!doc || !behind) return this.setView({ kind: 'none', error: null });
    // Kept current while the warning was up (see `updateView`), and its changes were written back meanwhile.
    this.setView(behind);
  }

  dismissNotice(): void {
    if (this.doc) this.updateView(this.doc, { notice: null });
  }

  /**
   * A Db for the document on screen now: its calls go through like `db`'s, but every one is refused with
   * `DocumentChangedError` once another document opens or it closes, even a call made after the switch (the next
   * write in a chain the old page began), and all of them if no document was showing. Pages and components make
   * one at init: they mount only while a document is open, and fresh for another one.
   */
  pinnedDb(): Db {
    const docId = this.shownDocId;
    return this.guardedDb(() => docId);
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

  private async enqueueOpen(op: () => Promise<void>): Promise<void> {
    if (this.opensRefused) throw new DocumentError('restarting');
    return this.enqueue(op);
  }

  /** Queues work nobody awaits (timers, activity). Unexpected errors are logged; the result never rejects. */
  private runInBackground(op: () => Promise<void>): Promise<void> {
    return this.enqueue(op).catch((e: unknown) => console.error('Astute Money:', e));
  }

  /** Holds db calls until `work` is done. Holds stack: a new one also waits for the one before. */
  private raiseBarrier(work: Promise<unknown>): void {
    const barrier: Promise<void> = Promise.allSettled([this.barrier, work]).then(() => {
      if (this.barrier === barrier) this.barrier = null;
    });
    this.barrier = barrier;
  }

  private async passBarrier(): Promise<void> {
    while (this.barrier) await this.barrier;
  }

  /**
   * Runs queued work that swaps or closes the working copy with db calls held until it's done. The work must
   * reach the document through `deps.driver`, never `this.db`, or it would wait on its own hold.
   */
  private async holding<T>(work: Promise<T>): Promise<T> {
    this.raiseBarrier(work);
    return await work;
  }

  // Guarded db and change tracking.

  /** `callFor` says which document a call is for, as the call is made (see `refuseIfChanged`). */
  private guardedDb(callFor: () => CallFor): Db {
    const { driver } = this.deps;
    return {
      select: async <T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]> => {
        const docId = callFor();
        if (this.barrier) await this.passBarrier();
        this.refuseIfChanged(docId);
        return driver.select<T>(sql, params);
      },
      execute: (sql, params) => this.guardedWrite(callFor(), () => driver.execute(sql, params)),
      transaction: (statements) => this.guardedWrite(callFor(), () => driver.transaction(statements)),
    };
  }

  private async guardedWrite<T>(docId: CallFor, write: () => Promise<T>): Promise<T> {
    // A write is activity too: after an idle release it retakes the file first.
    if (this.idleReleased) this.noteActivity();
    // Counted as in flight only after the wait, so a close queued ahead of a resume can't deadlock on it.
    if (this.barrier) await this.passBarrier();
    this.refuseIfChanged(docId);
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

  /**
   * A call made for a document (`docId`, its id) never runs against another one: if another file opened, a new
   * file was created (even over the same path), or the document closed while it waited, it's refused (pages for
   * the new file mount fresh). A reopen, reload or Save As keeps the document, so its calls go through. A call for
   * no document (null: a pinned Db made with none showing) is always refused; `db`'s calls made with none showing
   * (undefined) are left as they were.
   */
  private refuseIfChanged(docId: CallFor): void {
    if (docId !== undefined && this.doc?.id !== docId) throw new DocumentChangedError();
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
   * document stays as it is. `readOnly` opens without taking the lock; `ignoreLock` takes it anyway.
   * A target that can't be reached (after waiting for its recorded share) opens offline. A working copy with
   * pending changes is never replaced by the target: see `openPending`.
   */
  private openDocument(target: string, opts: OpenRequest): Promise<void> {
    // Reopening the current file: db calls wait until it's done (then land in the reopened document). A change
    // made mid-open would otherwise be copied over, or left behind a copy staged before its write-back. Another
    // file holds them only from when the current one closes (`replaceDocument`), and refuses them after.
    return this.doc?.target === target ? this.holding(this.openTarget(target, opts)) : this.openTarget(target, opts);
  }

  private async openTarget(target: string, opts: OpenRequest): Promise<void> {
    // Writes under way finish, then the flush, so reopening the current file copies in its latest save. From
    // here nothing can make its working copy pending (writes wait above): the record read below is final.
    await Promise.allSettled([...this.inFlightWrites]);
    await this.writeBack();
    const paths = await this.io.workingPaths(target);
    // Reopening the open file: it's the same document, so its record and id carry over.
    const same = this.doc?.target === target ? this.doc : null;
    const record = same ? same.record : await this.io.loadRecord(paths);
    let stat = await this.io.statTarget(target);
    if (!stat && record?.smbSource) stat = await this.io.waitForTarget(target, record.smbSource);
    if (!stat) {
      // The folder is there but the file isn't: gone, not unreachable. Thrown before anything closes. A
      // pending working copy still opens read-only (its unsaved changes are all that's left of the file).
      const folder = target.slice(0, target.lastIndexOf('/'));
      if (!record?.pending && (await this.io.exists(folder))) throw new DocumentError('not-found');
      return this.openUnreachable(target, paths, record, same);
    }
    await this.deps.files.cleanupTemps(target, STALE_TEMP_MS);
    const access = await this.accessFor(target, opts);
    if (!access) return;
    if (record?.pending && (await this.io.exists(paths.db))) {
      return this.openPending({ id: this.idFor(same), target, paths, record }, stat, access);
    }
    const baseline = await this.io.copyTargetIn(target, paths.theirs);
    const info = await this.io.validate(paths.theirs);
    await this.replaceDocument(target, async () => {
      await this.io.copyOverWorkingCopy(paths.theirs, paths.db);
      const invariantsChanged = await this.io.prepareWorkingCopy(paths.db);
      await this.activate(await this.newDoc(this.idFor(same), target, paths, baseline, false), access);
      const editable = access.mode === 'editable';
      if (editable && (info.userVersion < SCHEMA_VERSION || invariantsChanged)) await this.markDirty();
    });
  }

  /** Editable, or read-only because the other Mac has the file; null once the lock warning is up. */
  private async accessFor(target: string, opts: OpenRequest): Promise<Access | null> {
    if (opts.readOnly) return elsewhere(await this.io.lockHolder(target));
    if (opts.ignoreLock) return EDITABLE;
    const lock = await this.io.foreignLock(target);
    if (!lock) return EDITABLE;
    if (opts.readOnlyIfLocked) return elsewhere(lock.computer);
    this.showLockWarning(target, lock);
    return null;
  }

  /**
   * The target can't be reached: its working copy read-only if this Mac has one, else the unreachable screen.
   * `same` is the open document when it's this file.
   */
  private async openUnreachable(
    target: string,
    paths: WorkingPaths,
    record: WorkingCopyRecord | null,
    same: OpenDoc | null,
  ): Promise<void> {
    if (await this.io.exists(paths.db)) {
      const kept = record ?? { targetPath: target, baseline: null, pending: false, smbSource: null };
      const doc: OpenDoc = { id: this.idFor(same), target, paths, record: kept };
      return this.openWorkingCopy(doc, () => this.activate(doc, OFFLINE));
    }
    await this.holding(this.closeDocument());
    this.setView({ kind: 'unreachable', targetPath: target, server: serverLabel(record?.smbSource ?? null) });
  }

  /**
   * The working copy holds changes the target doesn't. Read-only shows them as they are. Editable writes them
   * back if the target is still the version they were made on, else shows the conflict (a record that never
   * saw the target can't tell, so it asks too). Like a conflict found mid-session, that one holds the file
   * while the user decides.
   */
  private async openPending(doc: OpenDoc, stat: FileStat, access: Access): Promise<void> {
    if (access.mode !== 'editable') return this.openWorkingCopy(doc, () => this.activate(doc, access));
    const { baseline } = doc.record;
    const changed = baseline === null || isChanged(stat, baseline);
    await this.openWorkingCopy(doc, async () => {
      if (!changed) {
        await this.activate(doc);
        return this.writeBack();
      }
      await this.adopt(doc, true);
      this.doc = doc;
      await this.showConflict(doc);
    });
  }

  /**
   * Opens a working copy as it is, in place of the current document, then shows it with `show`. It's checked
   * once the current document is closed: a crash may have left a journal that needs the driver to roll back.
   */
  private async openWorkingCopy(doc: OpenDoc, show: () => Promise<void>): Promise<void> {
    await this.replaceDocument(doc.target, async () => {
      await this.io.validateWorkingCopy(doc.paths.db);
      await this.io.prepareWorkingCopy(doc.paths.db);
      await show();
    });
  }

  /** `fill` runs on the freshly migrated working copy in place of the invariants step, before the first publish. */
  private async createDocument(target: string, fill?: (db: Db) => Promise<void>): Promise<void> {
    const paths = await this.io.workingPaths(target);
    await this.replaceDocument(target, async () => {
      await this.io.keepUnsavedChanges(target, paths);
      await this.deps.files.remove(paths.db);
      await this.io.prepareWorkingCopy(paths.db, fill);
      // A new document, even over the open file's own path.
      const doc = await this.newDoc(this.idFor(null), target, paths, null, true);
      if ((await this.publishChanges(doc)) !== 'saved') throw new DocumentError('save-failed');
      await this.activate(doc);
    });
  }

  /**
   * Closes the current document, then runs `open`; if that fails, falls back to the welcome screen. Db calls
   * wait throughout (stacked on the caller's hold for a same-file reopen or Save As), so none reach the driver
   * while it's closed or another file is going in.
   */
  private replaceDocument(target: string, open: () => Promise<void>): Promise<void> {
    return this.holding(this.closeThenOpen(target, open));
  }

  private async closeThenOpen(target: string, open: () => Promise<void>): Promise<void> {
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
    if (this.lockHeld) await this.io.releaseLock(target);
    this.lockHeld = false;
    this.idleReleased = false;
    await this.deps.driver.close().catch(noop);
    this.setView({ kind: 'none', error: errorMessage(e) });
  }

  /**
   * The id for a document about to open: the open document's when it's the same one (`same`: reopened, or
   * carried on by Save As), else a new one. Taken only once the open is going ahead, so an open that stops at the
   * lock warning or the unreachable screen hands out none.
   */
  private idFor(same: OpenDoc | null): number {
    return same?.id ?? ++this.docIds;
  }

  private async newDoc(id: number, target: string, paths: WorkingPaths, baseline: Baseline | null, pending: boolean) {
    const smbSource = await this.deps.files.volumeSmbSource(target).catch(() => null);
    const doc: OpenDoc = { id, target, paths, record: { targetPath: target, baseline, pending, smbSource } };
    await this.persistRecord(doc);
    return doc;
  }

  /**
   * Starts the timers, remembers the file and shows it open. Every path to an editable document comes through
   * here, so editable always takes the lock and starts the heartbeat. Read-only never holds the lock: the other
   * Mac has it, or the server can't be reached.
   */
  private async activate(doc: OpenDoc, access: Access = EDITABLE): Promise<void> {
    await this.adopt(doc, access.mode === 'editable');
    const meta = await readMeta(this.deps.driver);
    const shown = this.current;
    // Reopened over its own view (reconnecting, a resolved conflict): the data may differ, so pages reload.
    if ((shown.kind === 'open' || shown.kind === 'conflict') && shown.targetPath === doc.target) this.version++;
    this.doc = doc;
    this.lastActivity = this.now();
    this.setView({
      kind: 'open',
      targetPath: doc.target,
      docId: doc.id,
      ...access,
      meta,
      server: serverLabel(doc.record.smbSource),
      notice: null,
      version: this.version,
      ...this.saveFields(doc),
      ...(doc.record.pending && access.readOnlyReason ? { saveState: access.readOnlyReason === 'unreachable' ? 'offline' : 'held' } : {}),
    });
  }

  /** Takes the lock (editable) or makes sure it isn't held (read-only), starts the timers and remembers the file. */
  private async adopt(doc: OpenDoc, editable: boolean): Promise<void> {
    if (editable) {
      await this.takeLock(doc.target);
    } else {
      this.lockHeld = false;
      this.stopHeartbeat();
    }
    this.startTimers(editable);
    await this.rememberFile(doc.target);
  }

  private async rememberFile(target: string): Promise<void> {
    const { settings } = this.deps;
    const recent = await readRecentFiles(settings);
    await settings.set('lastFile', target);
    await settings.set('recentFiles', addRecent(recent, target));
  }

  // Write-back.

  /** Debounce or flush: publishes pending changes, or goes offline or shows the conflict. */
  private async writeBack(): Promise<void> {
    const doc = this.doc;
    if (!doc || !doc.record.pending || !this.canWriteBack(doc)) return;
    this.clearDebounce();
    const result = await this.publishChanges(doc);
    if (result === 'unreachable') this.goOffline(doc);
    else if (result === 'changed') await this.showConflict(doc);
  }

  /**
   * Editable, or editable behind a lock warning for another open: a change can land just before the warning
   * goes up, and it's written back like any other (on the debounce, or when Open anyway closes the document).
   */
  private canWriteBack(doc: OpenDoc): boolean {
    if (this.isEditable()) return true;
    const behind = this.viewBehindWarning;
    if (this.current.kind !== 'lockWarning' || behind?.kind !== 'open') return false;
    return behind.mode === 'editable' && behind.targetPath === doc.target;
  }

  /** Checks the target against the baseline, then stamps, snapshots and publishes the working copy. */
  private async publishChanges(doc: OpenDoc): Promise<'saved' | 'unreachable' | 'changed'> {
    if (doc.record.baseline !== null) {
      const stat = await this.io.statTarget(doc.target);
      if (stat === null) return 'unreachable';
      if (isChanged(stat, doc.record.baseline)) return 'changed';
    }
    const seq = this.changeSeq;
    this.updateView(doc, { saveState: 'saving' });
    try {
      await this.io.takeSnapshot(doc.paths.snapshot);
      let published: FileStat;
      try {
        published = await this.deps.files.publish(doc.paths.snapshot, doc.target, this.deps.instanceId);
      } catch {
        return 'unreachable';
      }
      // A change that landed after `seq` was captured may be missing from the snapshot: keep it pending.
      doc.record = { ...doc.record, baseline: published, pending: this.changeSeq !== seq };
      await this.persistRecord(doc);
      this.updateView(doc, { meta: await readMeta(this.deps.driver) });
      return 'saved';
    } finally {
      // Never left at 'saving', whatever failed: the record says what is still pending ('offline' is set by the caller).
      this.updateView(doc, this.saveFields(doc));
    }
  }

  /**
   * The server can't be reached: the changes stay pending in the working copy and the document goes read-only.
   * The lock can't be kept fresh, so it counts as let go; each poll tick looks for the server (`retryServer`).
   */
  private goOffline(doc: OpenDoc): void {
    this.clearDebounce();
    this.stopHeartbeat();
    this.lockHeld = false;
    this.updateView(doc, { ...OFFLINE, saveState: 'offline', hasPendingChanges: doc.record.pending });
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

  // Resolving a conflict and Save As. Both run under `holding`, so db calls wait while the working copy changes.

  private async resolve(choice: 'theirs' | 'mine'): Promise<void> {
    const doc = this.doc;
    const shown = this.current;
    if (!doc || shown.kind !== 'conflict') return;
    try {
      // The other Mac may have opened the file anyway meanwhile: nothing is written over its file or its lock.
      // The warning covers the conflict (Cancel goes back to it); Open anyway brings the conflict back, held here.
      const lock = await this.io.foreignLock(doc.target);
      if (lock) return this.showLockWarning(doc.target, lock);
      if (choice === 'theirs') await this.useTheirs(doc);
      else await this.keepMine(doc, shown.otherComputer ?? 'another Mac');
    } catch (e) {
      // Theirs can't be opened by this version: close with the reason. Mine is still pending in the working copy.
      if (e instanceof DocumentError) return this.abandon(doc.target, e);
      // Most likely the server went away: mine stays pending, and reconnecting brings the conflict back.
      console.error('Astute Money: resolving the conflict failed; changes stay in the working copy.', e);
      await this.io.prepareWorkingCopy(doc.paths.db);
      await this.activate(doc, OFFLINE);
    }
  }

  /** Use theirs: mine is kept as a conflict copy named for this Mac, then the target is loaded. */
  private async useTheirs(doc: OpenDoc): Promise<void> {
    const { driver, files, computerName } = this.deps;
    const copy = await this.io.conflictCopyFor(doc.target, computerName);
    await driver.close();
    await files.copy(doc.paths.db, copy);
    const baseline = await this.io.copyTargetIn(doc.target, doc.paths.theirs);
    const info = await this.io.validate(doc.paths.theirs);
    await this.io.copyOverWorkingCopy(doc.paths.theirs, doc.paths.db);
    const invariantsChanged = await this.io.prepareWorkingCopy(doc.paths.db);
    doc.record = { ...doc.record, baseline, pending: false };
    await this.persistRecord(doc);
    await this.activate(doc);
    if (info.userVersion < SCHEMA_VERSION || invariantsChanged) await this.markDirty();
  }

  /** Keep mine: theirs is kept as a conflict copy named for the other Mac, then mine is written over the target. */
  private async keepMine(doc: OpenDoc, otherComputer: string): Promise<void> {
    const copy = await this.io.conflictCopyFor(doc.target, otherComputer);
    // The baseline is the version that was copied: if the other Mac saves again meanwhile, the write-back sees it.
    const baseline = await this.io.copyTargetIn(doc.target, copy);
    doc.record = { ...doc.record, baseline, pending: true };
    await this.persistRecord(doc);
    const result = await this.publishChanges(doc);
    if (result === 'changed') return this.showConflict(doc);
    await this.activate(doc, result === 'saved' ? EDITABLE : OFFLINE);
  }

  /** Flushes, publishes a snapshot to `target`, then switches to it: its own working copy, record and lock. */
  private async saveDocumentAs(target: string): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    await Promise.allSettled([...this.inFlightWrites]);
    await this.writeBack();
    if (doc.record.pending) throw new DocumentError('save-failed');
    if (target === doc.target) return;
    const { files, instanceId } = this.deps;
    const paths = await this.io.workingPaths(target);
    await this.io.keepUnsavedChanges(target, paths);
    await this.io.takeSnapshot(doc.paths.snapshot);
    let published: FileStat;
    try {
      published = await files.publish(doc.paths.snapshot, target, instanceId);
    } catch {
      throw new DocumentError('save-failed');
    }
    // Closing the current document removes its lock. The same document goes on under the new path: calls held
    // meanwhile land in it.
    await this.replaceDocument(target, async () => {
      await this.io.copyOverWorkingCopy(doc.paths.db, paths.db);
      await this.io.prepareWorkingCopy(paths.db);
      await this.activate(await this.newDoc(this.idFor(doc), target, paths, published, false));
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
      await this.io.releaseLock(doc.target);
      await this.deps.driver.close();
      return doc.record.pending;
    } finally {
      this.doc = null;
      this.closing = false;
      this.lockHeld = false;
      this.idleReleased = false;
    }
  }

  // The other Mac: lock, watching the target, idle release.

  private showLockWarning(targetPath: string, lock: LockInfo): void {
    // A warning for yet another file (from the File menu) still covers the same document.
    if (this.current.kind !== 'lockWarning') this.viewBehindWarning = this.doc ? this.current : null;
    this.setView({ kind: 'lockWarning', targetPath, lock });
  }

  private async takeLock(target: string): Promise<void> {
    await this.io.writeOurLock(target);
    this.lockHeld = true;
  }

  /**
   * Editable with the lock held, or read-only because the other Mac has it: the target's saves are followed.
   * Not while this Mac's own unsaved changes are on screen read-only: they're never reloaded over.
   */
  private isWatching(): boolean {
    const v = this.current;
    if (v.kind !== 'open') return false;
    if (v.mode === 'editable') return this.lockHeld;
    return v.readOnlyReason === 'openElsewhere' && !this.doc?.record.pending;
  }

  /** Compares the target with the baseline and follows it if it changed. */
  private async checkTarget(): Promise<void> {
    const doc = this.doc;
    if (!doc || !this.isWatching()) return;
    const stat = await this.io.statTarget(doc.target);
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
    const { driver, computerName } = this.deps;
    let baseline: FileStat;
    try {
      baseline = await this.io.copyTargetIn(doc.target, doc.paths.theirs);
    } catch {
      return this.goOffline(doc);
    }
    try {
      const info = await this.io.validate(doc.paths.theirs);
      await driver.close();
      await this.io.copyOverWorkingCopy(doc.paths.theirs, doc.paths.db);
      const invariantsChanged = await this.io.prepareWorkingCopy(doc.paths.db);
      doc.record = { ...doc.record, baseline, pending: false };
      await this.persistRecord(doc);
      const meta = await readMeta(driver);
      const by = meta.lastSavedBy;
      const shown = this.current;
      // Read-only for the other Mac: the banner names whoever holds the lock now.
      const elsewhereNow = shown.kind === 'open' && shown.readOnlyReason === 'openElsewhere';
      const lockedBy = elsewhereNow ? await this.io.lockHolder(doc.target) : null;
      this.version++;
      this.updateView(doc, {
        meta,
        version: this.version,
        ...this.saveFields(doc),
        ...(lockedBy ? { lockedBy } : {}),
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
    await this.io.releaseLock(doc.target);
  }

  /**
   * Activity after an idle release: re-check the target, then retake the lock. If the other Mac took the file
   * meanwhile, the document closes behind the lock warning. Db calls wait behind `noteActivity`'s barrier.
   */
  private async resume(): Promise<void> {
    const doc = this.doc;
    if (!doc || !this.isEditable()) return;
    try {
      const stat = await this.io.statTarget(doc.target);
      if (stat === null) return this.goOffline(doc);
      const lock = await this.io.foreignLock(doc.target);
      if (lock) {
        await this.closeDocument();
        return this.showLockWarning(doc.target, lock);
      }
      if (isChanged(stat, doc.record.baseline)) await this.followTarget(doc);
      if (doc !== this.doc || !this.isEditable()) return;
      await this.takeLock(doc.target);
      this.startHeartbeat();
    } catch (e) {
      console.error('Astute Money: resuming after idle failed.', e);
      if (doc === this.doc) return this.goOffline(doc);
      // Closed on the way to the lock warning: don't leave its view up over a closed driver.
      this.setView({ kind: 'none', error: errorMessage(e) });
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
   * Keeps our lock fresh while we hold it (also behind a lock warning or conflict screen). Another instance
   * with a fresh lock took the file while ours was stale (this Mac slept, say): the file is let go to it, never
   * taken back. A failure (server gone) just lets the lock age.
   */
  private async heartbeat(): Promise<void> {
    const doc = this.doc;
    if (!doc || !this.lockHeld) return;
    let theirs: LockInfo | null;
    try {
      const lock = await readLock(this.deps.files, doc.target);
      theirs = isForeignFreshLock(lock, this.deps.instanceId, this.now(), this.timings.lockStaleMs) ? lock : null;
      if (!theirs) return await this.io.writeOurLock(doc.target);
    } catch {
      return; // The server may be gone.
    }
    await this.holding(this.yieldFile(doc, theirs));
  }

  /**
   * Lets the file go to the instance that took it. What's pending is written back first: a save of theirs
   * meanwhile shows the conflict, a lost server goes offline, and either stays. Otherwise the document stays
   * open read-only (writes wait for this, then are refused); `Open for editing` asks for the file back.
   */
  private async yieldFile(doc: OpenDoc, theirs: LockInfo): Promise<void> {
    this.stopHeartbeat();
    this.lockHeld = false;
    await Promise.allSettled([...this.inFlightWrites]);
    try {
      await this.writeBack();
    } finally {
      // Still editable (even if the write-back threw), or editable behind a lock warning for another file
      // (Cancel then shows it read-only). Offline and conflict aren't, so those views stay.
      if (doc === this.doc && this.canWriteBack(doc)) {
        this.updateView(doc, { ...elsewhere(theirs.computer), ...(doc.record.pending ? { saveState: 'held' as const } : {}) });
      }
    }
  }

  /**
   * Periodic tick: while offline, looks for the server; otherwise picks up the other Mac's saves, then lets go
   * of the file if this Mac is idle.
   */
  private async poll(): Promise<void> {
    if (this.isOffline()) return this.retryServer();
    await this.checkTarget();
    await this.releaseIfIdle();
  }

  private isOffline(): boolean {
    return this.current.kind === 'open' && this.current.readOnlyReason === 'unreachable';
  }

  /**
   * Offline and the target is back: open it again, lock check included. Pending changes are then written back,
   * or conflict. If the other Mac took the file meanwhile, it opens read-only rather than raising the lock
   * warning from a timer (a cancelled warning would come straight back on the next tick).
   */
  private async retryServer(): Promise<void> {
    const doc = this.doc;
    if (!doc || (await this.io.statTarget(doc.target)) === null) return;
    try {
      await this.openDocument(doc.target, { readOnlyIfLocked: true });
    } catch (e) {
      // This version can't open the file any more (say, the other Mac upgraded it): close it with the reason.
      // Anything else (the server dropping again) leaves it offline for the next tick.
      if (e instanceof DocumentError) return this.abandon(doc.target, e);
      throw e;
    }
  }

  // Small helpers.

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
    // An open view always shows `this.doc` (`activate` sets it first): db calls made now are for it.
    this.shownDocId = view.kind === 'open' ? view.docId : null;
    this.viewStore.set(view);
  }

  /** Patches the open view if it still shows this document, or the view a lock warning covers (for Cancel). */
  private updateView(doc: OpenDoc, patch: Partial<Omit<OpenView, 'kind'>>): void {
    if (doc !== this.doc) return;
    const behind = this.viewBehindWarning;
    if (this.current.kind === 'open') this.setView({ ...this.current, ...patch });
    else if (this.current.kind === 'lockWarning' && behind?.kind === 'open') this.viewBehindWarning = { ...behind, ...patch };
  }
}
