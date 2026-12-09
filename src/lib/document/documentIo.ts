import type { Db, DocumentInfo } from '../db/types';
import type { FileStat } from '../files/types';
import { DocumentError } from './errors';
import { applyInvariants } from './invariants';
import { isForeignFreshLock, readLock, removeLock, writeLock, type LockInfo } from './lock';
import { stampMeta } from './meta';
import { fileLabel, unusedConflictCopyPath } from './naming';
import { APPLICATION_ID, SCHEMA_VERSION, migrate } from './schema';
import type { SessionDeps, Timings } from './sessionTypes';
import { isChanged, loadRecord, pathsFor, workingIdFor, type WorkingCopyRecord } from './workingCopy';

export type WorkingPaths = ReturnType<typeof pathsFor>;

/** Copying the target in is retried while its stat changes underneath. */
const COPY_TRIES = 3;
/** How often the target is checked for while waiting for a share to mount. */
const MOUNT_CHECK_MS = 500;
/** SQLite's files beside a database. Only a rollback journal can appear here (no WAL), but none belong. */
const SQLITE_SIDE_FILES = ['-journal', '-wal', '-shm'];

/**
 * The file and SQLite steps `DocumentSession` is built from. Holds no session state: everything comes from
 * the session's deps, so each step can be reasoned about on its own.
 */
export class DocumentIo {
  private readonly deps: SessionDeps;
  private readonly timings: Timings;
  private readonly now: () => number;

  constructor(deps: SessionDeps, timings: Timings, now: () => number) {
    this.deps = deps;
    this.timings = timings;
    this.now = now;
  }

  async workingPaths(target: string): Promise<WorkingPaths> {
    await this.deps.files.ensureDir(this.deps.workingDir);
    return pathsFor(this.deps.workingDir, await workingIdFor(target));
  }

  loadRecord(paths: WorkingPaths): Promise<WorkingCopyRecord | null> {
    return loadRecord(this.deps.files, paths.record);
  }

  /** `null` when the target is missing or the server can't be reached. */
  async statTarget(target: string): Promise<FileStat | null> {
    try {
      return await this.deps.files.stat(target);
    } catch {
      return null;
    }
  }

  async exists(path: string): Promise<boolean> {
    return (await this.statTarget(path)) !== null;
  }

  /**
   * Asks macOS to mount the share (it uses the Keychain and may prompt), then checks for the target every
   * 500 ms for up to `reconnectWaitMs`. Returns its stat, or null if it never appeared.
   */
  async waitForTarget(target: string, smbSource: string): Promise<FileStat | null> {
    // A share that can't be opened just never appears.
    await this.deps.files.openSmb(smbSource).catch(() => {});
    for (let waited = 0; waited < this.timings.reconnectWaitMs; waited += MOUNT_CHECK_MS) {
      await new Promise((resolve) => setTimeout(resolve, MOUNT_CHECK_MS));
      const stat = await this.statTarget(target);
      if (stat) return stat;
    }
    return null;
  }

  /**
   * Copies the target to a local file, retrying while its stat changes underneath. Returns the stat from
   * before the last copy: if the target still changed mid-copy, that baseline makes the next check see the
   * change, so the other Mac's save is never silently overwritten.
   */
  async copyTargetIn(target: string, dest: string): Promise<FileStat> {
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
  async validate(localCopy: string): Promise<DocumentInfo> {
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

  /**
   * `validate` for a working copy left from before. If the app died mid-transaction, a hot journal is beside
   * it that only a read-write connection can roll back (`inspect` is read-only and fails on it), so the driver
   * opens it read-write and reads once first. The driver must have nothing else open; it's left closed.
   */
  async validateWorkingCopy(db: string): Promise<DocumentInfo> {
    const { driver } = this.deps;
    try {
      await driver.open(db, { readOnly: false });
      await driver.select('SELECT COUNT(*) FROM sqlite_master');
    } catch {
      throw new DocumentError('not-astute');
    } finally {
      await driver.close();
    }
    return this.validate(db);
  }

  /**
   * Copies `src` over the working copy `db`, which the driver must not have open. A rollback journal a crash
   * left beside the working copy belongs to its old contents, and SQLite would play it back into the new file,
   * corrupting it: it's removed first.
   */
  async copyOverWorkingCopy(src: string, db: string): Promise<void> {
    for (const suffix of SQLITE_SIDE_FILES) await this.deps.files.remove(`${db}${suffix}`);
    await this.deps.files.copy(src, db);
  }

  /**
   * Opens the working copy, migrates it and applies invariants; returns whether the invariants changed rows.
   * `fill` runs in place of the invariants step (a new document filled from a backup applies them itself).
   */
  async prepareWorkingCopy(dbPath: string, fill?: (db: Db) => Promise<void>): Promise<boolean> {
    const { driver } = this.deps;
    await driver.open(dbPath, { readOnly: false });
    await migrate(driver);
    const before = await this.totalChanges();
    await (fill ?? applyInvariants)(driver);
    return (await this.totalChanges()) > before;
  }

  /** Where a conflict copy of the target goes: named for `computer` and now, numbered if that name is taken. */
  conflictCopyFor(target: string, computer: string): Promise<string> {
    return unusedConflictCopyPath(target, computer, new Date(this.now()), (path) => this.exists(path));
  }

  /**
   * A new file is about to replace the target and its working copy. If that working copy holds changes that
   * never reached the share, they're kept next to the target as a conflict copy first; if that fails, nothing
   * is replaced.
   */
  async keepUnsavedChanges(target: string, paths: WorkingPaths): Promise<void> {
    const record = await this.loadRecord(paths);
    if (!record?.pending || !(await this.exists(paths.db))) return;
    const copy = await this.conflictCopyFor(target, this.deps.computerName);
    await this.deps.files.copy(paths.db, copy).catch(() => {
      throw new DocumentError('save-failed');
    });
  }

  /** Stamps the working copy as saved by this Mac now, then snapshots it to `snapshot` with `VACUUM INTO`. */
  async takeSnapshot(snapshot: string): Promise<void> {
    const { driver, files, computerName } = this.deps;
    await stampMeta(driver, computerName, new Date(this.now()).toISOString());
    await files.remove(snapshot);
    await driver.vacuumInto(snapshot);
  }

  private async totalChanges(): Promise<number> {
    const [row] = await this.deps.driver.select<{ n: number }>('SELECT total_changes() AS n');
    return row?.n ?? 0;
  }

  /**
   * The other Mac's fresh lock on the target, or null. A fresh lock from this computer is left over from before
   * a relaunch (one instance per Mac), so it doesn't count.
   */
  async foreignLock(target: string): Promise<LockInfo | null> {
    const lock = await readLock(this.deps.files, target);
    const { instanceId, computerName } = this.deps;
    const fresh = isForeignFreshLock(lock, instanceId, this.now(), this.timings.lockStaleMs);
    return fresh && lock?.computer !== computerName ? lock : null;
  }

  /** The computer named in the target's lock, if any (for the read-only banner). */
  async lockHolder(target: string): Promise<string | null> {
    try {
      return (await readLock(this.deps.files, target))?.computer ?? null;
    } catch {
      return null;
    }
  }

  writeOurLock(target: string): Promise<void> {
    const { computerName: computer, instanceId } = this.deps;
    return writeLock(this.deps.files, target, { computer, instanceId, heartbeatAt: this.now() });
  }

  /** Removes the lock if it is still ours. Errors are ignored: a lock left behind goes stale. */
  async releaseLock(target: string): Promise<void> {
    try {
      const lock = await readLock(this.deps.files, target);
      if (lock?.instanceId === this.deps.instanceId) await removeLock(this.deps.files, target);
    } catch {
      // The server may be gone.
    }
  }
}
