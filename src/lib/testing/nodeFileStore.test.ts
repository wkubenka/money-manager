import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeFileStore } from './nodeFileStore';

let root: string;
let share: string;
let local: string;
let store: NodeFileStore;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'nodefs-'));
  share = path.join(root, 'share');
  local = path.join(root, 'local');
  fs.mkdirSync(share);
  fs.mkdirSync(local);
  store = new NodeFileStore({ shareRoot: share });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('NodeFileStore', () => {
  it('publish replaces the target and leaves no temp file', async () => {
    const target = path.join(share, 'doc.astute');
    fs.writeFileSync(target, 'old');
    const snap = path.join(local, 'snap');
    fs.writeFileSync(snap, 'new');
    const st = await store.publish(snap, target, 'inst1');
    expect(fs.readFileSync(target, 'utf8')).toBe('new');
    expect(fs.readdirSync(share)).toEqual(['doc.astute']);
    expect(st.size).toBe(3);
    expect(store.publishCount).toBe(1);
  });

  it('stat returns null while unreachable, and for missing files', async () => {
    const target = path.join(share, 'doc.astute');
    fs.writeFileSync(target, 'x');
    fs.writeFileSync(path.join(local, 'x'), 'x');
    expect(await store.stat(target)).not.toBeNull();
    expect(await store.stat(path.join(share, 'nope'))).toBeNull();
    store.setReachable(false);
    expect(await store.stat(target)).toBeNull();
    expect(await store.stat(path.join(local, 'x'))).not.toBeNull();
  });

  it('publish rejects while unreachable', async () => {
    const snap = path.join(local, 'snap');
    fs.writeFileSync(snap, 'new');
    store.setReachable(false);
    await expect(store.publish(snap, path.join(share, 'doc.astute'), 'i')).rejects.toThrow();
    expect(store.publishCount).toBe(0);
    await expect(store.readText(path.join(share, 'a.lock'))).rejects.toThrow();
    // local paths keep working
    await store.writeText(path.join(local, 'w.txt'), 'hi');
    expect(await store.readText(path.join(local, 'w.txt'))).toBe('hi');
  });

  it('writeText replaces the file whole through a temp file and leaves no temp', async () => {
    const lock = path.join(share, 'doc.astute.lock');
    fs.writeFileSync(lock, 'old lock');
    // A reader mid-read sees the old file whole, never an emptied or half-written one.
    const reader = fs.openSync(lock, 'r');
    try {
      await store.writeText(lock, 'new lock');
      expect(fs.readFileSync(reader, 'utf8')).toBe('old lock');
    } finally {
      fs.closeSync(reader);
    }
    expect(fs.readFileSync(lock, 'utf8')).toBe('new lock');
    expect(fs.readdirSync(share)).toEqual(['doc.astute.lock']);
  });

  it('readText and remove handle missing files', async () => {
    expect(await store.readText(path.join(share, 'none'))).toBeNull();
    await store.remove(path.join(share, 'none'));
  });

  it('cleanupTemps removes only temps older than the threshold', async () => {
    const target = path.join(share, 'doc.astute');
    const oldTemp = path.join(share, '.doc.astute.tmp-a');
    const newTemp = path.join(share, '.doc.astute.tmp-b');
    const other = path.join(share, '.other.astute.tmp-a');
    for (const f of [target, oldTemp, newTemp, other]) fs.writeFileSync(f, 'x');
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(oldTemp, old, old);
    fs.utimesSync(other, old, old);
    await store.cleanupTemps(target, 30_000);
    expect(fs.readdirSync(share).sort()).toEqual(['.doc.astute.tmp-b', '.other.astute.tmp-a', 'doc.astute']);
  });

  it('openSmb calls the hook and volumeSmbSource returns the configured source', async () => {
    const urls: string[] = [];
    const s = new NodeFileStore({ shareRoot: share, smbSource: 'smb://h/s' });
    s.onOpenSmb = (u) => urls.push(u);
    await s.openSmb('smb://h/s');
    expect(urls).toEqual(['smb://h/s']);
    expect(await s.volumeSmbSource(path.join(share, 'a'))).toBe('smb://h/s');
    expect(await store.volumeSmbSource(path.join(share, 'a'))).toBeNull();
  });
});
