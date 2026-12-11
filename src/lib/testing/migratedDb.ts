import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyInvariants } from '../document/invariants';
import { migrate } from '../document/schema';
import { NodeDbDriver } from './nodeDriver';

/** A fresh migrated document in a temp dir. `dispose` closes it and removes the dir. */
export async function openMigratedDb(): Promise<{ db: NodeDbDriver; dispose(): Promise<void> }> {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astute-test-'));
	const db = new NodeDbDriver();
	await db.open(path.join(dir, 'test.astute'), { readOnly: false });
	await migrate(db);
	await applyInvariants(db);
	return {
		db,
		async dispose() {
			await db.close();
			fs.rmSync(dir, { recursive: true, force: true });
		}
	};
}
