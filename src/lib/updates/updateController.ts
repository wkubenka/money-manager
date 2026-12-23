import { writable, type Readable } from 'svelte/store';
import type { FoundUpdate, UpdateSource } from './updateSource';

export type UpdateState =
  | { kind: 'none' }
  | { kind: 'available'; version: string }
  | { kind: 'hidden'; version: string } // Later, for the rest of this run
  | { kind: 'downloading'; version: string }
  | { kind: 'failed'; version: string }
  | { kind: 'restarting'; version: string }; // file closing, installing, relaunching

export type MenuCheckResult = 'found' | 'upToDate' | 'failed' | 'disabled';

export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export interface UpdateControllerDeps {
  source: UpdateSource;
  /** False in dev builds. */
  enabled: boolean;
  /** `session.refuseOpens`: a file opened between the close and the relaunch would leave its lock on the share. */
  refuseOpens: (refuse: boolean) => void;
  /** closeFileAction(session); never throws. */
  closeFile: () => Promise<void>;
  relaunch: () => Promise<void>;
}

export class UpdateController {
  private readonly deps: UpdateControllerDeps;
  private readonly store = writable<UpdateState>({ kind: 'none' });
  private current: UpdateState = { kind: 'none' };
  private found: FoundUpdate | null = null;
  private stopChecks: (() => void) | null = null;

  readonly state: Readable<UpdateState> = { subscribe: this.store.subscribe };

  constructor(deps: UpdateControllerDeps) {
    this.deps = deps;
  }

  private set(next: UpdateState): void {
    this.current = next;
    this.store.set(next);
  }

  private get busy(): boolean {
    return this.current.kind === 'downloading' || this.current.kind === 'restarting';
  }

  async checkAutomatically(): Promise<void> {
    if (!this.deps.enabled || this.busy) return;
    let update: FoundUpdate | null;
    try {
      update = await this.deps.source.check();
    } catch {
      return;
    }
    // The failure stays on screen, but Try again gets the latest release: it may replace a broken one.
    if (this.current.kind === 'failed' && update) {
      this.found = update;
      this.set({ kind: 'failed', version: update.version });
      return;
    }
    // Otherwise only none and available move on an automatic check; hidden, failed and busy states stay.
    if (this.current.kind !== 'none' && this.current.kind !== 'available') return;
    if (update) {
      this.found = update;
      this.set({ kind: 'available', version: update.version });
    } else {
      this.set({ kind: 'none' });
    }
  }

  async checkFromMenu(): Promise<MenuCheckResult> {
    if (!this.deps.enabled) return 'disabled';
    if (this.busy) return 'found';
    let update: FoundUpdate | null;
    try {
      update = await this.deps.source.check();
    } catch (e) {
      console.error('Astute Money: update check failed', e);
      // An update started while the check ran: the banner already says Downloading.
      return this.busy ? 'found' : 'failed';
    }
    // An update started while the check ran: the banner is already up.
    if (this.busy) return 'found';
    if (update) {
      this.found = update;
      this.set({ kind: 'available', version: update.version });
      return 'found';
    }
    this.set({ kind: 'none' });
    return 'upToDate';
  }

  later(): void {
    if (this.current.kind === 'available') {
      this.set({ kind: 'hidden', version: this.current.version });
    }
  }

  async updateAndRestart(): Promise<void> {
    const found = this.found;
    if (!found) return;
    if (this.current.kind !== 'available' && this.current.kind !== 'failed') return;
    const version = found.version;
    this.set({ kind: 'downloading', version });
    try {
      await found.download();
    } catch (e) {
      console.error('Astute Money: update download failed', e);
      this.set({ kind: 'failed', version });
      return;
    }
    this.set({ kind: 'restarting', version });
    this.deps.refuseOpens(true);
    try {
      await this.deps.closeFile();
      await found.install();
      await this.deps.relaunch();
    } catch (e) {
      console.error('Astute Money: update install failed', e);
      this.deps.refuseOpens(false);
      this.set({ kind: 'failed', version });
    }
  }

  /** Checks now and on a timer. While that runs, another call only returns the same stop. */
  startAutomaticChecks(intervalMs: number = UPDATE_CHECK_INTERVAL_MS): () => void {
    if (this.stopChecks) return this.stopChecks;
    void this.checkAutomatically();
    const timer = setInterval(() => void this.checkAutomatically(), intervalMs);
    const stop = () => {
      clearInterval(timer);
      if (this.stopChecks === stop) this.stopChecks = null;
    };
    this.stopChecks = stop;
    return stop;
  }
}
