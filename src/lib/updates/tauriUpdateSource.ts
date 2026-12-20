import { check } from '@tauri-apps/plugin-updater';
import type { FoundUpdate, UpdateSource } from './updateSource';

/** Thin wrapper over the updater plugin's `check()`. */
export class TauriUpdateSource implements UpdateSource {
  async check(): Promise<FoundUpdate | null> {
    const update = await check();
    if (!update) return null;
    return {
      version: update.version,
      download: () => update.download(),
      install: () => update.install(),
    };
  }
}
