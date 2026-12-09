import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/types';
import { DocumentChangedError } from '../document/errors';
import { DEFAULT_TIMINGS } from '../document/session';
import { makeHarness, type Harness } from '../testing/harness';
import { createLiveQuery, type LiveQuery } from './liveQuery.svelte';

const { pollMs } = DEFAULT_TIMINGS;

let h: Harness;
let stop: (() => void) | undefined;

beforeEach(() => {
  h = makeHarness();
});

afterEach(async () => {
  stop?.();
  stop = undefined;
  await h.dispose();
  vi.restoreAllMocks();
});

function start<T>(load: (db: Db) => Promise<T>): LiveQuery<T> {
  let q!: LiveQuery<T>;
  stop = $effect.root(() => {
    q = createLiveQuery(h.session, load);
  });
  flushSync();
  return q;
}

const countPlans = async (db: Db) =>
  (await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM spending_plans'))[0].n;

async function openSeeded() {
  await h.seedTarget();
  await h.session.openFile(h.target);
}

describe('createLiveQuery', () => {
  it('loads once the document is open', async () => {
    const q = start(countPlans);
    expect(q.data).toBeUndefined();
    await openSeeded();
    await q.settled();
    expect(q.data).toBe(0);
    expect(q.error).toBeNull();
  });

  it('loads again when the other Mac’s save is picked up', async () => {
    await openSeeded();
    const q = start(countPlans);
    await q.settled();
    expect(q.data).toBe(0);
    h.otherMac.edit("INSERT INTO spending_plans (name, monthly_income) VALUES ('Theirs', 1)");
    await h.advance(pollMs);
    await q.settled();
    expect(q.data).toBe(1);
  });

  it('keeps the last data and shows no error when the open file changed mid-load', async () => {
    await openSeeded();
    let calls = 0;
    const q = start(async () => {
      if (++calls === 2) throw new DocumentChangedError();
      return 'first';
    });
    await q.settled();
    expect(q.data).toBe('first');
    await q.refresh();
    expect(q.data).toBe('first');
    expect(q.error).toBeNull();
  });

  it('shows the error message when a load fails, and clears it on success', async () => {
    await openSeeded();
    let fail = true;
    const q = start(async () => {
      if (fail) throw new Error('boom');
      return 'ok';
    });
    await q.settled();
    expect(q.error).toBe('boom');
    fail = false;
    await q.refresh();
    expect(q.error).toBeNull();
    expect(q.data).toBe('ok');
  });

  it('keeps only the latest load when two overlap', async () => {
    await openSeeded();
    const pending: Array<(v: string) => void> = [];
    let first = true;
    const q = start<string>(() => {
      if (first) {
        first = false;
        return Promise.resolve('initial');
      }
      return new Promise<string>((resolve) => pending.push(resolve));
    });
    await q.settled();
    const a = q.refresh();
    const b = q.refresh();
    pending[1]('second');
    await b;
    pending[0]('first');
    await a;
    await q.settled();
    expect(q.data).toBe('second');
  });
});
