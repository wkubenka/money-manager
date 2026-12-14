import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { normalizeSql, selectRows } from '../testing/schemaSql';
import { MIGRATIONS, SCHEMA_VERSION } from './schema';

/**
 * Freezes each released schema version. `migrate()` runs only the steps above a file's `user_version`, so an edit
 * to an existing step never reaches files already at that version. Each version k has a snapshot of step k's
 * statements exactly as MIGRATIONS runs them, then SQL that builds what steps 1 to k build. Any change to a released
 * step fails here, even with the file-format doc updated: its schema, its data statements, or the text it runs.
 */
// Beside this file, whatever the working directory. (Vite rewrites `new URL('./…', import.meta.url)` as an asset.)
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema-snapshots');
const SHOWN_DIR = 'src/lib/document/schema-snapshots';
const WRITE = process.env.WRITE_NEW_SCHEMA_SNAPSHOTS === '1';
const RUN_WRITE = 'WRITE_NEW_SCHEMA_SNAPSHOTS=1 npx vitest run src/lib/document/schemaSnapshots.test.ts';

const snapshotPath = (version: number) => path.join(DIR, `v${version}.sql`);

/**
 * A snapshot's opening comment. It must not contain a blank line: the test compares only what follows the first one,
 * so rewording this never forces rewriting a released snapshot.
 */
function header(version: number): string {
  return [
    `-- Schema version ${version}, frozen by src/lib/document/schemaSnapshots.test.ts.`,
    `-- The commented lines are step ${version} exactly as MIGRATIONS runs it. The SQL after them builds the tables,`,
    `-- indexes and rows that ${version === 1 ? 'step 1 builds' : `steps 1 to ${version} build`}, leaving row timestamps to their defaults.`,
    '-- Once the step is merged to main, never edit it or this file: a schema change is a new step.',
  ].join('\n');
}

/** A snapshot without its header. */
const body = (snapshot: string) => snapshot.slice(snapshot.indexOf('\n\n') + 2);

/** Step `version` as text, every line commented out: each statement's `sql` verbatim, then its params if it has any. */
function stepText(version: number): string {
  return MIGRATIONS[version - 1]
    .flatMap(({ sql, params }) => [
      ...`${sql};`.split('\n'),
      ...(params && params.length > 0 ? [`params: ${JSON.stringify(params)}`] : []),
    ])
    .map((line) => (line === '' ? '--' : `-- ${line}`))
    .join('\n');
}

/** A value as a SQL literal. */
function literal(value: unknown): string {
  if (value === null) return 'NULL';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`;
  throw new Error(`No SQL literal for ${typeof value} values`);
}

/**
 * SQL that rebuilds a database's tables, indexes and rows: objects in the order they were created, so each comes
 * after what it depends on, then each table's rows without their timestamps.
 */
function contents(db: Database.Database): string {
  const objects = db
    .prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY rowid")
    .all() as { type: string; name: string; sql: string }[];
  const lines = objects.map((o) => `${normalizeSql(o.sql)};`);
  for (const { name } of objects.filter((o) => o.type === 'table')) {
    const columns = (db.prepare('SELECT name FROM pragma_table_info(?) ORDER BY cid').all(name) as { name: string }[])
      .map((c) => c.name)
      .filter((column) => column !== 'created_at' && column !== 'updated_at');
    const list = columns.map((column) => `"${column}"`).join(', ');
    for (const row of db.prepare(selectRows(name, columns)).raw().all() as unknown[][]) {
      lines.push(`INSERT INTO "${name}" (${list}) VALUES (${row.map(literal).join(', ')});`);
    }
  }
  return lines.join('\n');
}

/** A fresh database built by the first `version` steps, each in its own transaction as `migrate()` runs them. */
function build(version: number): Database.Database {
  const db = new Database(':memory:');
  for (const step of MIGRATIONS.slice(0, version)) {
    db.transaction(() => {
      for (const { sql, params } of step) db.prepare(sql).run(...(params ?? []));
    })();
  }
  return db;
}

function read<T>(db: Database.Database, readDb: (db: Database.Database) => T): T {
  try {
    return readDb(db);
  } finally {
    db.close();
  }
}

/** What `v<version>.sql` holds. */
const snapshot = (version: number) =>
  `${header(version)}\n\n${stepText(version)}\n\n${read(build(version), contents)}\n`;

describe('released schema versions', () => {
  for (let version = 1; version <= SCHEMA_VERSION; version++) {
    const file = snapshotPath(version);

    it(`version ${version} is unchanged`, () => {
      const actual = snapshot(version);
      if (!existsSync(file)) {
        if (WRITE) {
          writeFileSync(file, actual);
          return;
        }
        expect.fail(`No snapshot for schema version ${version}. Write it with ${RUN_WRITE}, read it, and commit it.`);
      }
      expect(
        body(actual),
        `Schema version ${version} changed. Files already at version ${version} never run its steps again, so put ` +
          `the change in a new MIGRATIONS step. If step ${version} isn't merged to main yet, delete ` +
          `${SHOWN_DIR}/v${version}.sql and write it again with ${RUN_WRITE}.`,
      ).toBe(body(readFileSync(file, 'utf8')));
    });

    it.skipIf(!existsSync(file))(`version ${version}'s snapshot builds what its steps build`, () => {
      const rebuilt = read(new Database(':memory:'), (db) => {
        db.exec(readFileSync(file, 'utf8'));
        return contents(db);
      });
      expect(rebuilt).toBe(read(build(version), contents));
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
