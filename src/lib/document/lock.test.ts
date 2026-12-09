import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeFileStore } from '../testing/nodeFileStore';
import { isForeignFreshLock, lockPathFor, readLock, removeLock, writeLock } from './lock';

const STALE = 180_000;
const now = 10_000_000;
const lock = (heartbeatAt: number, instanceId = 'other') => ({ computer: 'Mac', instanceId, heartbeatAt });

let root: string;
let store: NodeFileStore;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'));
  store = new NodeFileStore({ shareRoot: root });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('lock', () => {
  it('lockPathFor appends .lock', () => {
    expect(lockPathFor('/Volumes/Share/My Money.astute')).toBe('/Volumes/Share/My Money.astute.lock');
  });

  it('isForeignFreshLock', () => {
    expect(isForeignFreshLock(lock(now, 'me'), 'me', now, STALE)).toBe(false);
    expect(isForeignFreshLock(lock(now - 120_000), 'me', now, STALE)).toBe(true);
    expect(isForeignFreshLock(lock(now - 240_000), 'me', now, STALE)).toBe(false);
    expect(isForeignFreshLock(lock(now + 60_000), 'me', now, STALE)).toBe(true);
    expect(isForeignFreshLock(null, 'me', now, STALE)).toBe(false);
  });

  it('readLock returns null when missing', async () => {
    expect(await readLock(store, path.join(root, 'a.astute'))).toBeNull();
  });

  it('readLock returns null for invalid JSON', async () => {
    const target = path.join(root, 'a.astute');
    fs.writeFileSync(lockPathFor(target), '{nope');
    expect(await readLock(store, target)).toBeNull();
  });

  it('readLock returns null for wrong shape', async () => {
    const target = path.join(root, 'a.astute');
    fs.writeFileSync(lockPathFor(target), JSON.stringify({ computer: 'x' }));
    expect(await readLock(store, target)).toBeNull();
  });

  it('write, read and remove round-trip', async () => {
    const target = path.join(root, 'a.astute');
    await writeLock(store, target, lock(5));
    expect(await readLock(store, target)).toEqual(lock(5));
    await removeLock(store, target);
    expect(await readLock(store, target)).toBeNull();
  });
});
