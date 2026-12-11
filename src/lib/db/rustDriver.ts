import { invoke } from '@tauri-apps/api/core';
import type { DbDriver, DocumentInfo, ExecResult, SqlValue, Statement } from './types';

/** Thin wrapper over the Rust `db_*` commands. Rust requires `params` to be an array. */
export class RustDbDriver implements DbDriver {
  async open(path: string, opts: { readOnly: boolean }): Promise<void> {
    await invoke('db_open', { path, readOnly: opts.readOnly });
  }

  async close(): Promise<void> {
    await invoke('db_close', {});
  }

  async select<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]> {
    return invoke<T[]>('db_select', { sql, params: params ?? [] });
  }

  async execute(sql: string, params?: SqlValue[]): Promise<ExecResult> {
    return invoke<ExecResult>('db_execute', { sql, params: params ?? [] });
  }

  async transaction(statements: Statement[]): Promise<ExecResult[]> {
    return invoke<ExecResult[]>('db_transaction', {
      statements: statements.map((s) => ({ sql: s.sql, params: s.params ?? [] }))
    });
  }

  async vacuumInto(path: string): Promise<void> {
    await invoke('db_vacuum_into', { path });
  }

  async inspect(path: string): Promise<DocumentInfo> {
    return invoke<DocumentInfo>('db_inspect', { path });
  }
}
