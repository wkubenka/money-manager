function splitPath(target: string): { dir: string; base: string } {
  const i = target.lastIndexOf('/');
  return i < 0 ? { dir: '', base: target } : { dir: target.slice(0, i), base: target.slice(i + 1) };
}

export function fileLabel(target: string): string {
  return splitPath(target).base;
}

export function serverLabel(smbSource: string | null): string | null {
  if (smbSource === null) return null;
  try {
    return new URL(smbSource).hostname || null;
  } catch {
    return null;
  }
}

export function conflictCopyPath(target: string, computer: string, at: Date): string {
  const { dir, base } = splitPath(target);
  const stem = base.replace(/\.astute$/, '');
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  const time = `${pad(at.getHours())}${pad(at.getMinutes())}`;
  const who = computer.replace(/[/:]/g, '-');
  const name = `${stem} (conflict from ${who} ${date} ${time}).astute`;
  return dir ? `${dir}/${name}` : name;
}

/**
 * `conflictCopyPath`, numbered Finder-style before the extension (` 2`, ` 3`, …) while that name is taken,
 * so a second conflict copy in the same minute never replaces the first.
 */
export async function unusedConflictCopyPath(
  target: string,
  computer: string,
  at: Date,
  exists: (path: string) => Promise<boolean>,
): Promise<string> {
  const first = conflictCopyPath(target, computer, at);
  const stem = first.replace(/\.astute$/, '');
  let candidate = first;
  for (let n = 2; await exists(candidate); n++) candidate = `${stem} ${n}.astute`;
  return candidate;
}
