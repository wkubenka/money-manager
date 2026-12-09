import type { Db, DocumentMeta } from '../db/types';

export async function readMeta(db: Db): Promise<DocumentMeta> {
  const rows = await db.select<{
    save_counter: number;
    last_saved_by: string | null;
    last_saved_at: string | null;
  }>('SELECT save_counter, last_saved_by, last_saved_at FROM document_meta WHERE id = 1');
  const row = rows[0];
  if (!row) throw new Error('document_meta row is missing');
  return { saveCounter: row.save_counter, lastSavedBy: row.last_saved_by, lastSavedAt: row.last_saved_at };
}

export async function stampMeta(db: Db, computer: string, nowIso: string): Promise<void> {
  await db.execute(
    'UPDATE document_meta SET save_counter = save_counter + 1, last_saved_by = ?, last_saved_at = ? WHERE id = 1',
    [computer, nowIso]
  );
}
