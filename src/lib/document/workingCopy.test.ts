import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeFileStore } from '../testing/nodeFileStore';
import { isChanged, loadRecord, pathsFor, saveRecord, workingIdFor } from './workingCopy';

let root: string;
let store: NodeFileStore;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wc-'));
  store = new NodeFileStore({ shareRoot: root });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('workingCopy', () => {
  it('workingIdFor is stable and differs for different paths', async () => {
    const a = await workingIdFor('/Volumes/A/x.astute');
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(await workingIdFor('/Volumes/A/x.astute')).toBe(a);
    expect(await workingIdFor('/Volumes/B/x.astute')).not.toBe(a);
  });

  it('pathsFor', () => {
    expect(pathsFor('/w', 'abc')).toEqual({
      db: '/w/abc.astute',
      record: '/w/abc.json',
      snapshot: '/w/abc.snapshot.astute',
      theirs: '/w/abc.theirs.astute',
    });
  });

  it('isChanged', () => {
    const b = { mtimeMs: 1, size: 2 };
    expect(isChanged({ mtimeMs: 1, size: 2 }, b)).toBe(false);
    expect(isChanged({ mtimeMs: 3, size: 2 }, b)).toBe(true);
    expect(isChanged({ mtimeMs: 1, size: 9 }, b)).toBe(true);
    expect(isChanged({ mtimeMs: 1, size: 2 }, null)).toBe(false);
  });

  it('record round-trips; missing or invalid is null', async () => {
    const p = path.join(root, 'r.json');
    expect(await loadRecord(store, p)).toBeNull();
    const rec = { targetPath: '/t.astute', baseline: { mtimeMs: 1, size: 2 }, pending: true, smbSource: null };
    await saveRecord(store, p, rec);
    expect(await loadRecord(store, p)).toEqual(rec);
    fs.writeFileSync(p, 'garbage');
    expect(await loadRecord(store, p)).toBeNull();
  });
});
