import { check } from '@tauri-apps/plugin-updater';
import type { FoundUpdate, UpdateSource } from './updateSource';

// The plugin has no timeout of its own: a stalled connection (a captive portal, say) would never answer.
const CHECK_TIMEOUT_MS = 30_000;
/** For the whole download, about 9 MB. */
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;

/** Thin wrapper over the updater plugin's `check()`. */
export class TauriUpdateSource implements UpdateSource {
  async check(): Promise<FoundUpdate | null> {
    const update = await check({ timeout: CHECK_TIMEOUT_MS });
    if (!update) return null;
    return {
      version: update.version,
      download: () => update.download(undefined, { timeout: DOWNLOAD_TIMEOUT_MS }),
      install: () => update.install(),
    };
  }
}
