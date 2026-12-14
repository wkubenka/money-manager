import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { normalizeSql, selectRows } from './schemaSql';

describe('normalizeSql', () => {
  it('drops layout outside quotes', () => {
    expect(normalizeSql('CREATE TABLE t (\n  a INTEGER ,\n  b TEXT\n)')).toBe('CREATE TABLE t(a INTEGER,b TEXT)');
  });

  it('keeps every character inside quoted strings and identifiers', () => {
    expect(
      normalizeSql(
        `CREATE TABLE "my  table" (label TEXT DEFAULT 'Rich Life, Guilt-Free', ` +
          `kind TEXT CHECK (kind IN ('save up', 'pay  off')), [odd ( name] INT, \`x , y\` INT)`,
      ),
    ).toBe(
      `CREATE TABLE "my  table"(label TEXT DEFAULT 'Rich Life, Guilt-Free',` +
        `kind TEXT CHECK(kind IN('save up','pay  off')),[odd ( name] INT,\`x , y\` INT)`,
    );
  });

  it('reads a doubled quote as part of its string', () => {
    expect(normalizeSql("DEFAULT 'it''s  here' , x")).toBe("DEFAULT 'it''s  here',x");
  });
});

describe('selectRows', () => {
  it('reads a WITHOUT ROWID table, ordered by its columns', () => {
    const db = new Database(':memory:');
    try {
      db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID; INSERT INTO settings VALUES ('b', '2'), ('a', '1')");
      expect(db.prepare(selectRows('settings', ['key', 'value'])).all()).toEqual([
        { key: 'a', value: '1' },
        { key: 'b', value: '2' },
      ]);
    } finally {
      db.close();
    }
  });
});
