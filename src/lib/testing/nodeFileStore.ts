import fs from 'node:fs';
import path from 'node:path';
import type { FileStat, FileStore } from '../files/types';

/** Numbers `writeText`'s temp files, so two stores (this Mac and the other) never share one. */
let textWrites = 0;

/** Node test double for the Rust fs/sys commands. Never import from app code. */
export class NodeFileStore implements FileStore {
  onOpenSmb?: (url: string) => void;
  publishCount = 0;
  private reachable = true;
  private readonly shareRoot: string;
  private readonly smbSource: string | null;

  constructor(opts: { shareRoot: string; smbSource?: string | null }) {
    this.shareRoot = path.resolve(opts.shareRoot);
    this.smbSource = opts.smbSource ?? null;
  }

  setReachable(reachable: boolean): void {
    this.reachable = reachable;
  }

  private onShare(p: string): boolean {
    const rel = path.relative(this.shareRoot, path.resolve(p));
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  }

  private guard(...paths: string[]): void {
    if (!this.reachable && paths.some((p) => this.onShare(p))) {
      throw new Error('share is unreachable');
    }
  }

  private toStat(s: fs.Stats): FileStat {
    return { mtimeMs: s.mtimeMs, size: s.size };
  }

  async stat(p: string): Promise<FileStat | null> {
    if (!this.reachable && this.onShare(p)) return null;
    try {
      return this.toStat(fs.statSync(p));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  async copy(src: string, dst: string): Promise<void> {
    this.guard(src, dst);
    fs.copyFileSync(src, dst);
  }

  async publish(snapshot: string, target: string, instanceId: string): Promise<FileStat> {
    this.guard(snapshot, target);
    const tmp = path.join(path.dirname(target), `.${path.basename(target)}.tmp-${instanceId}`);
    try {
      fs.copyFileSync(snapshot, tmp);
      const fd = fs.openSync(tmp, 'r+');
      try {
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, target);
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      throw e;
    }
    this.publishCount++;
    return this.toStat(fs.statSync(target));
  }

  async readText(p: string): Promise<string | null> {
    this.guard(p);
    try {
      return fs.readFileSync(p, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  /** Like the Rust command: a temp file beside `p`, renamed over it, so a reader never sees a partial file. */
  async writeText(p: string, text: string): Promise<void> {
    this.guard(p);
    const tmp = path.join(path.dirname(p), `.${path.basename(p)}.tmp-${process.pid}-${++textWrites}`);
    try {
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, p);
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      throw e;
    }
  }

  async remove(p: string): Promise<void> {
    this.guard(p);
    fs.rmSync(p, { force: true });
  }

  async cleanupTemps(target: string, olderThanMs: number): Promise<void> {
    this.guard(target);
    const dir = path.dirname(target);
    const prefix = `.${path.basename(target)}.tmp-`;
    const now = Date.now();
    for (const name of fs.readdirSync(dir)) {
      if (!name.startsWith(prefix)) continue;
      const full = path.join(dir, name);
      if (now - fs.statSync(full).mtimeMs > olderThanMs) fs.rmSync(full, { force: true });
    }
  }

  async ensureDir(p: string): Promise<void> {
    this.guard(p);
    fs.mkdirSync(p, { recursive: true });
  }

  async volumeSmbSource(p: string): Promise<string | null> {
    this.guard(p);
    return this.onShare(p) ? this.smbSource : null;
  }

  async openSmb(url: string): Promise<void> {
    this.onOpenSmb?.(url);
  }
}
