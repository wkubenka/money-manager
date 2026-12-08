import type { FileStore } from '../files/types';

export interface LockInfo {
  computer: string;
  instanceId: string;
  heartbeatAt: number;
}

export function lockPathFor(target: string): string {
  return `${target}.lock`;
}

function isLockInfo(v: unknown): v is LockInfo {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.computer === 'string' && typeof o.instanceId === 'string' && typeof o.heartbeatAt === 'number'
  );
}

export async function readLock(files: FileStore, target: string): Promise<LockInfo | null> {
  const text = await files.readText(lockPathFor(target));
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return isLockInfo(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function writeLock(files: FileStore, target: string, lock: LockInfo): Promise<void> {
  await files.writeText(lockPathFor(target), JSON.stringify(lock));
}

export async function removeLock(files: FileStore, target: string): Promise<void> {
  await files.remove(lockPathFor(target));
}

/** True when the lock belongs to another instance and its heartbeat is recent (or in the future). */
export function isForeignFreshLock(
  lock: LockInfo | null,
  instanceId: string,
  now: number,
  staleMs: number,
): boolean {
  return lock !== null && lock.instanceId !== instanceId && now - lock.heartbeatAt < staleMs;
}
