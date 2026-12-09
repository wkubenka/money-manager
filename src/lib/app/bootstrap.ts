import { invoke } from '@tauri-apps/api/core';
import { RustDbDriver } from '../db/rustDriver';
import { DocumentSession } from '../document/session';
import { TauriFileStore } from '../files/tauriFileStore';
import { PluginSettings } from '../settings/pluginSettings';

/** Wires the real Tauri adapters into a session. The caller calls `start()`. */
export async function createAppSession(): Promise<DocumentSession> {
  const [workingDir, computerName] = await Promise.all([
    invoke<string>('sys_working_dir'),
    invoke<string>('sys_computer_name'),
  ]);
  return new DocumentSession({
    driver: new RustDbDriver(),
    files: new TauriFileStore(),
    settings: new PluginSettings(),
    workingDir,
    instanceId: crypto.randomUUID(),
    computerName,
  });
}
