import fs from 'node:fs';
import Database from 'better-sqlite3';
import type {
  DbDriver,
  DocumentInfo,
  DocumentMeta,
  ExecResult,
  SqlValue,
  Statement
} from '../db/types';

/** Node test double for the Rust db commands. Never import from app code. */
export class NodeDbDriver implements DbDriver {
  /** Every path passed to `open`, in order (inspect uses its own connection and is not logged). */
  readonly openedPaths: string[] = [];
  private conn: Database.Database | null = null;

  private get db(): Database.Database {
    if (!this.conn) throw new Error('database is not open');
    return this.conn;
  }

  async open(path: string, opts: { readOnly: boolean }): Promise<void> {
    this.conn?.close();
    this.conn = null;
    this.openedPaths.push(path);
    const conn = new Database(path, { readonly: opts.readOnly, fileMustExist: opts.readOnly });
    conn.pragma('foreign_keys = ON');
    this.conn = conn;
  }

  async close(): Promise<void> {
    this.conn?.close();
    this.conn = null;
  }

  async select<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]> {
    return this.db.prepare(sql).all(...(params ?? [])) as T[];
  }

  async execute(sql: string, params?: SqlValue[]): Promise<ExecResult> {
    const r = this.db.prepare(sql).run(...(params ?? []));
    return { rowsAffected: r.changes, lastInsertId: Number(r.lastInsertRowid) };
  }

  async transaction(statements: Statement[]): Promise<ExecResult[]> {
    const db = this.db;
    return db.transaction(() =>
      statements.map((s) => {
        const r = db.prepare(s.sql).run(...(s.params ?? []));
        return { rowsAffected: r.changes, lastInsertId: Number(r.lastInsertRowid) };
      })
    )();
  }

  async vacuumInto(path: string): Promise<void> {
    fs.rmSync(path, { force: true });
    this.db.prepare('VACUUM INTO ?').run(path);
  }

  async inspect(path: string): Promise<DocumentInfo> {
    const conn = new Database(path, { readonly: true, fileMustExist: true });
    try {
      const check = conn.pragma('quick_check', { simple: true });
      if (check !== 'ok') throw new Error(`quick_check failed: ${String(check)}`);
      const applicationId = conn.pragma('application_id', { simple: true }) as number;
      const userVersion = conn.pragma('user_version', { simple: true }) as number;
      const hasMeta = conn
        .prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'document_meta'")
        .get() as { n: number };
      let meta: DocumentMeta | null = null;
      if (hasMeta.n > 0) {
        const row = conn
          .prepare('SELECT save_counter, last_saved_by, last_saved_at FROM document_meta LIMIT 1')
          .get() as { save_counter: number; last_saved_by: string | null; last_saved_at: string | null } | undefined;
        if (row) {
          meta = {
            saveCounter: row.save_counter,
            lastSavedBy: row.last_saved_by,
            lastSavedAt: row.last_saved_at
          };
        }
      }
      return { applicationId, userVersion, meta };
    } finally {
      conn.close();
    }
  }
}
