import { invoke } from '@tauri-apps/api/core';
import type { FileStat, FileStore } from './types';

/** Thin wrapper over the Rust `fs_*` and `sys_*` commands. */
export class TauriFileStore implements FileStore {
  stat(path: string): Promise<FileStat | null> {
    return invoke<FileStat | null>('fs_stat', { path });
  }

  async copy(src: string, dst: string): Promise<void> {
    await invoke('fs_copy', { src, dst });
  }

  publish(snapshot: string, target: string, instanceId: string): Promise<FileStat> {
    return invoke<FileStat>('fs_publish', { snapshot, target, instanceId });
  }

  readText(path: string): Promise<string | null> {
    return invoke<string | null>('fs_read_text', { path });
  }

  async writeText(path: string, text: string): Promise<void> {
    await invoke('fs_write_text', { path, text });
  }

  async remove(path: string): Promise<void> {
    await invoke('fs_remove', { path });
  }

  async cleanupTemps(target: string, olderThanMs: number): Promise<void> {
    await invoke('fs_cleanup_temps', { target, olderThanMs });
  }

  async ensureDir(path: string): Promise<void> {
    await invoke('fs_ensure_dir', { path });
  }

  volumeSmbSource(path: string): Promise<string | null> {
    return invoke<string | null>('sys_volume_smb_source', { path });
  }

  async openSmb(url: string): Promise<void> {
    await invoke('sys_open_smb', { url });
  }
}
