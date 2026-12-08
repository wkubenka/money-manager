export interface FileStat {
  mtimeMs: number;
  size: number;
}

export interface FileStore {
  stat(path: string): Promise<FileStat | null>;
  copy(src: string, dst: string): Promise<void>;
  publish(snapshot: string, target: string, instanceId: string): Promise<FileStat>;
  readText(path: string): Promise<string | null>;
  writeText(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
  cleanupTemps(target: string, olderThanMs: number): Promise<void>;
  ensureDir(path: string): Promise<void>;
  volumeSmbSource(path: string): Promise<string | null>;
  openSmb(url: string): Promise<void>;
}
