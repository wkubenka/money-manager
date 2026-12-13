import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { normalizeSql } from '../testing/schemaSql';
import { MIGRATIONS, SCHEMA_VERSION } from './schema';

/**
 * Freezes each released schema version. `migrate()` runs only the steps above a file's `user_version`, so an edit
 * to an existing step never reaches files already at that version. Each version k has a snapshot of what
 * MIGRATIONS[0..k-1] alone build; a change to a released step fails here, even with the file-format doc updated.
 */
const DIR = 'src/lib/document/schema-snapshots';
const WRITE = process.env.WRITE_NEW_SCHEMA_SNAPSHOTS === '1';
const RUN_WRITE = `WRITE_NEW_SCHEMA_SNAPSHOTS=1 npx vitest run ${path.join('src/lib/document', 'schemaSnapshots.test.ts')}`;

const snapshotPath = (version: number) => path.join(DIR, `v${version}.sql`);

/** The database the first `version` steps build, as text: its schema SQL without layout, then the rows they insert. */
function schemaAt(version: number): string {
	const db = new Database(':memory:');
	try {
		for (const step of MIGRATIONS.slice(0, version)) {
			db.transaction(() => {
				for (const { sql, params } of step) db.prepare(sql).run(...(params ?? []));
			})();
		}
		const objects = db
			.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
			.all() as { type: string; name: string; sql: string | null }[];
		const lines = [
			`-- Schema version ${version}: what MIGRATIONS[0..${version - 1}] build, frozen by schemaSnapshots.test.ts.`,
			'-- Released: never edit a released step or this file. A schema change is a new MIGRATIONS step and a new snapshot.',
			'',
			...objects.filter((o) => o.sql !== null).map((o) => `${normalizeSql(o.sql as string)};`),
			'',
			'-- Rows the steps insert (created_at and updated_at left out):'
		];
		for (const table of objects.filter((o) => o.type === 'table').map((o) => o.name)) {
			const columns = (db.prepare('SELECT name FROM pragma_table_info(?) ORDER BY cid').all(table) as { name: string }[])
				.map((c) => c.name)
				.filter((name) => name !== 'created_at' && name !== 'updated_at');
			const rows = db.prepare(`SELECT ${columns.map((c) => `"${c}"`).join(', ')} FROM "${table}" ORDER BY rowid`).all();
			if (rows.length > 0) lines.push(`-- ${table}: ${JSON.stringify(rows)}`);
		}
		return lines.join('\n') + '\n';
	} finally {
		db.close();
	}
}

describe('released schema versions', () => {
	for (let version = 1; version <= SCHEMA_VERSION; version++) {
		it(`version ${version} is unchanged`, () => {
			const file = snapshotPath(version);
			const actual = schemaAt(version);
			if (!existsSync(file)) {
				if (WRITE) {
					writeFileSync(file, actual);
					return;
				}
				expect.fail(`No snapshot for schema version ${version}. Write it with ${RUN_WRITE}, read it, and commit it.`);
			}
			expect(
				actual,
				`Schema version ${version} changed. Files already at version ${version} never run its steps again, so put ` +
					`the change in a new MIGRATIONS step. Only if changing a released version is intended, delete ${file} ` +
					`and write it again with ${RUN_WRITE}.`
			).toBe(readFileSync(file, 'utf8'));
		});
	}

	it('has no snapshot for a version MIGRATIONS no longer builds', () => {
		const versions = readdirSync(DIR)
			.map((name) => /^v(\d+)\.sql$/.exec(name))
			.filter((m) => m !== null)
			.map((m) => Number(m[1]));
		const stray = versions.filter((v) => v > SCHEMA_VERSION);
		expect(stray, `Snapshots exist for versions MIGRATIONS doesn't reach: a released step was removed.`).toEqual([]);
	});
});
