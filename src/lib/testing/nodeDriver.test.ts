import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeDbDriver } from './nodeDriver';

let dir: string;
let driver: NodeDbDriver;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodedriver-'));
  driver = new NodeDbDriver();
});
afterEach(async () => {
  await driver.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function openWithTable(name = 'a.db') {
  const p = path.join(dir, name);
  await driver.open(p, { readOnly: false });
  await driver.execute('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
  return p;
}

describe('NodeDbDriver', () => {
  it('select returns rows as objects', async () => {
    await openWithTable();
    await driver.execute('INSERT INTO t (name) VALUES (?)', ['x']);
    expect(await driver.select('SELECT id, name FROM t')).toEqual([{ id: 1, name: 'x' }]);
  });

  it('execute returns lastInsertId', async () => {
    await openWithTable();
    const r = await driver.execute('INSERT INTO t (name) VALUES (?)', ['x']);
    expect(r).toEqual({ rowsAffected: 1, lastInsertId: 1 });
  });

  it('transaction rolls back when a statement fails', async () => {
    await openWithTable();
    await expect(
      driver.transaction([
        { sql: 'INSERT INTO t (name) VALUES (?)', params: ['ok'] },
        { sql: 'INSERT INTO t (name) VALUES (?)', params: [null] }
      ])
    ).rejects.toThrow();
    expect(await driver.select('SELECT * FROM t')).toEqual([]);
  });

  it('transaction returns each statement result in order', async () => {
    await driver.open(path.join(dir, 'a.db'), { readOnly: false });
    await driver.execute('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
    const results = await driver.transaction([
      { sql: "INSERT INTO t (v) VALUES ('a')" },
      { sql: "INSERT INTO t (v) VALUES ('b')" },
      { sql: "UPDATE t SET v = 'c'" }
    ]);
    expect(results).toEqual([
      { rowsAffected: 1, lastInsertId: 1 },
      { rowsAffected: 1, lastInsertId: 2 },
      { rowsAffected: 2, lastInsertId: 2 }
    ]);
  });

  it('lastInsertId after an UPDATE still names the last insert', async () => {
    await driver.open(path.join(dir, 'a.db'), { readOnly: false });
    await driver.execute('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
    await driver.execute("INSERT INTO t (v) VALUES ('a')");
    expect(await driver.execute("UPDATE t SET v = 'b'")).toEqual({ rowsAffected: 1, lastInsertId: 1 });
  });

  it('read-only open rejects writes', async () => {
    const p = await openWithTable();
    await driver.close();
    await driver.open(p, { readOnly: true });
    await expect(driver.execute('INSERT INTO t (name) VALUES (?)', ['x'])).rejects.toThrow();
  });

  it('records opened paths and enables foreign keys', async () => {
    const p = await openWithTable();
    expect(driver.openedPaths).toEqual([p]);
    expect(await driver.select('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
  });

  it('vacuumInto writes a standalone copy', async () => {
    await openWithTable();
    await driver.execute('INSERT INTO t (name) VALUES (?)', ['x']);
    const copy = path.join(dir, 'copy.db');
    fs.writeFileSync(copy, 'stale');
    await driver.vacuumInto(copy);
    const info = await driver.inspect(copy);
    expect(info.meta).toBeNull();
    const c = new Database(copy, { readonly: true });
    expect(c.prepare('SELECT name FROM t').all()).toEqual([{ name: 'x' }]);
    c.close();
  });

  it('inspect reads pragmas and document_meta', async () => {
    const p = path.join(dir, 'm.db');
    const db = new Database(p);
    db.pragma('application_id = 1234');
    db.pragma('user_version = 7');
    db.exec('CREATE TABLE document_meta (save_counter INTEGER, last_saved_by TEXT, last_saved_at TEXT)');
    db.exec("INSERT INTO document_meta VALUES (3, 'mac', '2026-01-01T00:00:00Z')");
    db.close();
    expect(await driver.inspect(p)).toEqual({
      applicationId: 1234,
      userVersion: 7,
      meta: { saveCounter: 3, lastSavedBy: 'mac', lastSavedAt: '2026-01-01T00:00:00Z' }
    });
  });

  it('inspect throws for a non-SQLite file', async () => {
    const p = path.join(dir, 'bad.db');
    fs.writeFileSync(p, 'this is definitely not a sqlite database file at all');
    await expect(driver.inspect(p)).rejects.toThrow();
  });

  it('inspect throws for a truncated file', async () => {
    const p = path.join(dir, 'full.db');
    const db = new Database(p);
    db.pragma('application_id = 1234');
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
    const ins = db.prepare('INSERT INTO t (v) VALUES (?)');
    // One transaction: 2000 autocommitted inserts each fsync and time out when the suite runs in parallel.
    db.transaction(() => {
      for (let i = 0; i < 2000; i++) ins.run('x'.repeat(100));
    })();
    db.close();
    const trunc = path.join(dir, 'trunc.db');
    fs.writeFileSync(trunc, fs.readFileSync(p).subarray(0, 100));
    await expect(driver.inspect(trunc)).rejects.toThrow();
  });
});
