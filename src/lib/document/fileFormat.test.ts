import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BackupSchema } from '../backup/schema';
import { CATEGORY, PLANNED_CATEGORIES } from '../spending/category';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import { APPLICATION_ID, SCHEMA_VERSION } from './schema';
import { DEFAULT_TIMINGS } from './sessionTypes';

/**
 * Keeps docs/astute-file-format.md in step with the code: a schema change, a new allowed value or a new
 * lock timing fails here until the document says the same thing.
 */
const DOC_PATH = 'docs/astute-file-format.md';
const STALE = `${DOC_PATH} is out of date with the code; update it to match`;

let docLines: string[];
let db: NodeDbDriver;
let dispose: () => Promise<void>;

beforeAll(async () => {
  docLines = readFileSync(DOC_PATH, 'utf8').split('\n');
  ({ db, dispose } = await openMigratedDb());
});

afterAll(async () => {
  await dispose?.();
});

/** The lines under a heading line such as `## Tables`, up to the next heading at the same or a higher level. */
function section(heading: string, lines: string[] = docLines): string[] {
  const start = lines.indexOf(heading);
  if (start < 0) throw new Error(`${DOC_PATH} has no "${heading}" heading`);
  const level = heading.indexOf(' ');
  const end = lines.findIndex((line, i) => i > start && /^#+ /.test(line) && line.indexOf(' ') <= level);
  return lines.slice(start + 1, end < 0 ? undefined : end);
}

/** The `### ` headings in `lines`, each with the lines under it. */
function subsections(lines: string[]): { heading: string; lines: string[] }[] {
  return lines
    .filter((line) => line.startsWith('### '))
    .map((heading) => ({ heading, lines: section(heading, lines) }));
}

/** The body rows of the first Markdown table in `lines`, as trimmed cells. */
function firstTable(lines: string[]): string[][] {
  const start = lines.findIndex((line) => line.startsWith('|'));
  if (start < 0) return [];
  const rows: string[][] = [];
  // The first two lines are the header and the separator.
  for (const raw of lines.slice(start + 2)) {
    const line = raw.trim();
    if (!line.startsWith('|')) break;
    rows.push(line.slice(1, -1).split('|').map((cell) => cell.trim()));
  }
  return rows;
}

/** The `code` spans in a Markdown cell. */
function code(cell: string): string[] {
  return [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
}

/** The value cell of the quick-reference row whose label is exactly `label`. */
function quickReference(label: string): string {
  const row = firstTable(section('## Quick reference')).find(([first]) => first === label);
  if (!row) throw new Error(`${DOC_PATH} has no "${label}" row in its quick reference`);
  return row[1];
}

interface Column {
  column: string;
  type: string;
  nullable: 'yes' | 'no';
  default: string | null;
}

describe(DOC_PATH, () => {
  it('lists every table and column the schema creates', async () => {
    const tables = await db.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    );
    const fromSchema: Record<string, Column[]> = {};
    for (const { name } of tables) {
      const columns = await db.select<{
        name: string;
        type: string;
        notnull: number;
        dflt_value: string | null;
        pk: number;
      }>('SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(?) ORDER BY cid', [name]);
      fromSchema[name] = columns.map((c) => ({
        column: c.name,
        type: c.pk ? `${c.type} PRIMARY KEY` : c.type,
        nullable: c.notnull || c.pk ? 'no' : 'yes',
        default: c.dflt_value,
      }));
    }

    const fromDoc: Record<string, Column[]> = {};
    for (const { heading, lines } of subsections(section('## Tables'))) {
      fromDoc[code(heading)[0]] = firstTable(lines).map(([column, type, nullable, defaultValue]) => ({
        column: code(column)[0],
        type,
        nullable: nullable as Column['nullable'],
        default: code(defaultValue)[0] ?? null,
      }));
    }

    expect(fromDoc, STALE).toEqual(fromSchema);
  });

  it('lists every foreign key', async () => {
    const fromSchema: string[][] = [];
    const tables = await db.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    );
    for (const { name } of tables) {
      const keys = await db.select<{ from: string; table: string; to: string; on_delete: string }>(
        'SELECT "from", "table", "to", on_delete FROM pragma_foreign_key_list(?)',
        [name],
      );
      for (const key of keys) fromSchema.push([`${name}.${key.from}`, `${key.table}.${key.to}`, key.on_delete]);
    }

    const fromDoc = firstTable(section('## Relationships')).map(([column, references, onDelete]) => [
      code(column)[0],
      code(references)[0],
      onDelete,
    ]);

    expect(fromDoc.sort(), STALE).toEqual(fromSchema.sort());
  });

  it('lists every index', async () => {
    const indexes = await db.select<{ name: string; tbl_name: string }>(
      "SELECT name, tbl_name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL",
    );
    const fromSchema: string[][] = [];
    for (const index of indexes) {
      const columns = await db.select<{ name: string }>(
        'SELECT name FROM pragma_index_info(?) ORDER BY seqno',
        [index.name],
      );
      fromSchema.push([index.name, index.tbl_name, columns.map((c) => c.name).join(', ')]);
    }

    const fromDoc = firstTable(section('## Indexes')).map(([name, table, columns]) => [
      code(name)[0],
      code(table)[0],
      code(columns).join(', '),
    ]);

    expect(fromDoc.sort(), STALE).toEqual(fromSchema.sort());
  });

  it('lists the values the code allows in each coded column', () => {
    const backup = BackupSchema.shape;
    const fromCode: Record<string, string[]> = {
      'spending_plan_items.category': [...PLANNED_CATEGORIES],
      'expenses.category': Object.keys(CATEGORY),
      'net_worth_accounts.category': [...backup.net_worth_accounts.element.shape.category.options],
      'debt_scenarios.strategy': [...backup.debt_scenarios.element.shape.strategy.options],
    };

    const fromDoc = Object.fromEntries(
      firstTable(section('## Allowed values')).map(([column, values]) => [code(column)[0], code(values)]),
    );

    expect(fromDoc, STALE).toEqual(fromCode);
  });

  it('gives the application id and schema version', () => {
    const ids = code(quickReference('`PRAGMA application_id`'));
    expect(ids.length, STALE).toBeGreaterThan(0);
    for (const id of ids) expect(Number(id), STALE).toBe(APPLICATION_ID);

    expect(code(quickReference('Schema version (`PRAGMA user_version`)')), STALE).toEqual([String(SCHEMA_VERSION)]);
  });

  it('gives the lock and change-check timings', () => {
    const { heartbeatMs, lockStaleMs, idleMs, pollMs } = DEFAULT_TIMINGS;
    expect(quickReference('Lock heartbeat'), STALE).toContain(`${heartbeatMs / 1000} seconds`);
    expect(quickReference('A lock is stale after'), STALE).toContain(`${lockStaleMs / 60_000} minutes`);
    expect(quickReference('Astute lets go of its lock after'), STALE).toContain(`${idleMs / 60_000} minutes`);
    expect(quickReference('Astute checks the file for changes'), STALE).toContain(`${pollMs / 1000} seconds`);
  });

  it('has a version history entry for every schema version', () => {
    const versions = firstTable(section('## Version history')).map(([version]) => Number(version));
    const expected = Array.from({ length: SCHEMA_VERSION }, (_, i) => i + 1);
    expect(versions, STALE).toEqual(expected);
  });
});
