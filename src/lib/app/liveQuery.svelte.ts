import type { Db } from '../db/types';
import { DocumentChangedError } from '../document/errors';
import type { DocumentSession } from '../document/session';
import { getSession } from './sessionContext';

export interface LiveQuery<T> {
  readonly data: T | undefined;
  readonly error: string | null;
  /** Loads again now. Pages call it after their own writes. */
  refresh(): Promise<void>;
  /** Resolves when the latest load has finished. */
  settled(): Promise<void>;
}

/** Loads when a document is open, and again whenever its targetPath or version changes. Needs an effect context. */
export function createLiveQuery<T>(session: DocumentSession, load: (db: Db) => Promise<T>): LiveQuery<T> {
  let data = $state<T | undefined>(undefined);
  let error = $state<string | null>(null);
  let seq = 0;
  let lastKey: string | null = null;
  let latest: Promise<void> = Promise.resolve();

  function run(): Promise<void> {
    const mine = ++seq;
    const p = (async () => {
      try {
        // Pinned per load, so one load never reads from two files.
        const result = await load(session.pinnedDb());
        if (mine !== seq) return;
        data = result;
        error = null;
      } catch (e) {
        if (mine !== seq || e instanceof DocumentChangedError) return;
        error = e instanceof Error ? e.message : String(e);
      }
    })();
    latest = p;
    return p;
  }

  $effect(() =>
    session.view.subscribe((view) => {
      if (view.kind !== 'open') {
        lastKey = null;
        return;
      }
      const key = `${view.targetPath}#${view.version}`;
      if (key === lastKey) return;
      lastKey = key;
      void run();
    }),
  );

  return {
    get data() {
      return data;
    },
    get error() {
      return error;
    },
    refresh: run,
    async settled() {
      let seen: Promise<void>;
      do {
        seen = latest;
        await seen;
      } while (seen !== latest);
    },
  };
}

/** createLiveQuery with the session from context; call during component init. */
export function liveQuery<T>(load: (db: Db) => Promise<T>): LiveQuery<T> {
  return createLiveQuery(getSession(), load);
}
