import { load, type Store } from '@tauri-apps/plugin-store';
import type { SettingsStore } from './types';

/** App settings persisted by the Tauri store plugin in `settings.json`. */
export class PluginSettings implements SettingsStore {
  private store: Promise<Store> | null = null;

  private open(): Promise<Store> {
    this.store ??= load('settings.json', { defaults: {}, autoSave: true });
    return this.store;
  }

  async get<T>(key: string): Promise<T | undefined> {
    return (await this.open()).get<T>(key);
  }

  async set(key: string, value: unknown): Promise<void> {
    const store = await this.open();
    await store.set(key, value);
    await store.save();
  }
}
