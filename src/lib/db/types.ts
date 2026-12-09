export type SqlValue = string | number | null;

export interface Statement {
  sql: string;
  params?: SqlValue[];
}

export interface ExecResult {
  rowsAffected: number;
  /**
   * SQLite's `last_insert_rowid()` after the statement. It is set by this statement only if the statement
   * inserted a row. After an UPDATE or DELETE it still names an earlier insert, so read it only after an INSERT.
   */
  lastInsertId: number;
}

export interface DocumentMeta {
  saveCounter: number;
  lastSavedBy: string | null;
  lastSavedAt: string | null;
}

export interface DocumentInfo {
  applicationId: number;
  userVersion: number;
  meta: DocumentMeta | null;
}

export interface Db {
  select<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  execute(sql: string, params?: SqlValue[]): Promise<ExecResult>;
  transaction(statements: Statement[]): Promise<ExecResult[]>;
}

export interface DbDriver extends Db {
  open(path: string, opts: { readOnly: boolean }): Promise<void>;
  close(): Promise<void>;
  vacuumInto(path: string): Promise<void>;
  inspect(path: string): Promise<DocumentInfo>;
}
