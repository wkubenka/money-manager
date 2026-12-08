import type { FileStat, FileStore } from '../files/types';

export interface Baseline {
  mtimeMs: number;
  size: number;
}

export interface WorkingCopyRecord {
  targetPath: string;
  baseline: Baseline | null;
  pending: boolean;
  smbSource: string | null;
}

export async function workingIdFor(target: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(target));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 16);
}

export function pathsFor(workingDir: string, id: string) {
  return {
    db: `${workingDir}/${id}.astute`,
    record: `${workingDir}/${id}.json`,
    snapshot: `${workingDir}/${id}.snapshot.astute`,
    theirs: `${workingDir}/${id}.theirs.astute`,
  };
}

function isBaseline(v: unknown): v is Baseline {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o.mtimeMs === 'number' && typeof o.size === 'number';
}

function isRecord(v: unknown): v is WorkingCopyRecord {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.targetPath === 'string' &&
    typeof o.pending === 'boolean' &&
    (o.baseline === null || isBaseline(o.baseline)) &&
    (o.smbSource === null || typeof o.smbSource === 'string')
  );
}

export async function loadRecord(files: FileStore, recordPath: string): Promise<WorkingCopyRecord | null> {
  const text = await files.readText(recordPath);
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveRecord(
  files: FileStore,
  recordPath: string,
  record: WorkingCopyRecord,
): Promise<void> {
  await files.writeText(recordPath, JSON.stringify(record));
}

/** A null baseline (never published) counts as not changed. */
export function isChanged(stat: FileStat, baseline: Baseline | null): boolean {
  return baseline !== null && (stat.mtimeMs !== baseline.mtimeMs || stat.size !== baseline.size);
}
