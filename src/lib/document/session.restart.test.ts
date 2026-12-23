import fs from 'node:fs';
import path from 'node:path';
import { get } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fixture from '../backup/fixtures/backup-v2.json';
import { validateBackup } from '../backup/schema';
import { makeHarness, type Harness } from '../testing/harness';
import { DocumentError } from './errors';
import { lockPathFor } from './lock';

let h: Harness;

beforeEach(async () => {
  h = makeHarness();
  await h.seedTarget();
});

afterEach(async () => {
  await h.dispose();
});

const RESTARTING = new DocumentError('restarting');

describe('DocumentSession while an update restarts the app', () => {
  it('opens nothing, so the relaunch leaves no lock on the share', async () => {
    await h.session.openFile(h.target);
    h.session.refuseOpens(true);
    const closing = h.session.close();

    await expect(h.session.openFile(h.target)).rejects.toEqual(RESTARTING);
    await closing;

    expect(get(h.session.view)).toEqual({ kind: 'none', error: null });
    expect(fs.existsSync(lockPathFor(h.target))).toBe(false);
  });

  it('creates and imports nothing', async () => {
    const other = path.join(h.shareRoot, 'Other.astute');
    const backup = validateBackup(fixture);
    if (!backup.ok) throw new Error(backup.errors.join('\n'));
    h.session.refuseOpens(true);

    await expect(h.session.createFile(other)).rejects.toEqual(RESTARTING);
    await expect(h.session.importBackupTo(other, backup.backup)).rejects.toEqual(RESTARTING);

    expect(fs.existsSync(other)).toBe(false);
  });

  it('opens files again once the restart is called off', async () => {
    h.session.refuseOpens(true);
    h.session.refuseOpens(false);

    await h.session.openFile(h.target);

    expect(h.openView().mode).toBe('editable');
  });
});
