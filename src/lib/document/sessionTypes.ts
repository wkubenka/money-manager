import type { DbDriver, DocumentMeta } from '../db/types';
import type { FileStore } from '../files/types';
import type { SettingsStore } from '../settings/types';
import type { LockInfo } from './lock';

export const DEFAULT_TIMINGS = {
  debounceMs: 1500,
  heartbeatMs: 45_000,
  lockStaleMs: 180_000,
  idleMs: 900_000,
  pollMs: 15_000,
  reconnectWaitMs: 8_000,
};
export type Timings = typeof DEFAULT_TIMINGS;

export type SaveState = 'saved' | 'pending' | 'saving' | 'offline' | 'held';

export type SessionView =
  | { kind: 'starting' }
  | { kind: 'none'; error: string | null }
  | { kind: 'unreachable'; targetPath: string; server: string | null }
  | { kind: 'lockWarning'; targetPath: string; lock: LockInfo }
  | { kind: 'conflict'; targetPath: string; otherComputer: string | null; otherSavedAt: string | null }
  | {
      kind: 'open';
      targetPath: string;
      /** Which document this is: kept by a reopen, reload or Save As; new for another file or a new file. */
      docId: number;
      mode: 'editable' | 'readOnly';
      readOnlyReason: 'unreachable' | 'openElsewhere' | null;
      /** The lock holder's computer when read-only because of `openElsewhere`; null otherwise. */
      lockedBy: string | null;
      saveState: SaveState;
      meta: DocumentMeta;
      hasPendingChanges: boolean;
      server: string | null;
      notice: string | null;
      version: number;
    };

export type OpenView = Extract<SessionView, { kind: 'open' }>;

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
