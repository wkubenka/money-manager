import type { SettingsStore } from '../settings/types';

export function addRecent(list: string[], path: string, max = 10): string[] {
  return [path, ...list.filter((p) => p !== path)].slice(0, max);
}

/** The recent files, newest first. A missing or damaged setting reads as no recent files. */
export async function readRecentFiles(settings: SettingsStore): Promise<string[]> {
  const saved = await settings.get<unknown>('recentFiles');
  return Array.isArray(saved) ? saved.filter((p): p is string => typeof p === 'string') : [];
}

function split(path: string): { dir: string; base: string } {
  const i = path.lastIndexOf('/');
  return i < 0 ? { dir: '', base: path } : { dir: path.slice(0, i), base: path.slice(i + 1) };
}

/**
 * Open Recent labels: the file name, with its folder added when another entry has the same name
 * (`My Money.astute — Financial`), and the whole folder path if the folder names match too.
 */
export function recentLabels(paths: string[]): string[] {
  const parts = paths.map(split);
  const count = (key: (p: { dir: string; base: string }) => string, value: string) =>
    parts.filter((p) => key(p) === value).length;
  const folderName = (dir: string) => split(dir).base;
  return parts.map(({ dir, base }) => {
    if (count((p) => p.base, base) < 2) return base;
    const folder = folderName(dir);
    const sameFolderName = count((p) => (p.base === base ? folderName(p.dir) : ''), folder);
    return `${base} — ${sameFolderName < 2 ? folder : dir}`;
  });
}

/** The folder a file is in, with the home folder shown as `~`. */
export function folderLabel(path: string, home: string | null): string {
  const { dir } = split(path);
  if (home && (dir === home || dir.startsWith(`${home}/`))) return `~${dir.slice(home.length)}`;
  return dir;
}
