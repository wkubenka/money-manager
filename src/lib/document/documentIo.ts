import type { DocumentInfo } from '../db/types';
import type { FileStat } from '../files/types';
import { DocumentError } from './errors';
import { applyInvariants } from './invariants';
import { isForeignFreshLock, readLock, removeLock, writeLock, type LockInfo } from './lock';
import { fileLabel } from './naming';
import { APPLICATION_ID, SCHEMA_VERSION, migrate } from './schema';
import type { SessionDeps, Timings } from './sessionTypes';
import { isChanged, pathsFor, workingIdFor } from './workingCopy';

export type WorkingPaths = ReturnType<typeof pathsFor>;

/** Copying the target in is retried while its stat changes underneath. */
const COPY_TRIES = 3;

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

  /** `null` when the target is missing or the server can't be reached. */
  async statTarget(target: string): Promise<FileStat | null> {
    try {
      return await this.deps.files.stat(target);
    } catch {
      return null;
    }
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

  /** Opens the working copy, migrates it and applies invariants; returns whether the invariants changed rows. */
  async prepareWorkingCopy(dbPath: string): Promise<boolean> {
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
