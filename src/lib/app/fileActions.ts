import { invoke } from '@tauri-apps/api/core';
import { message, open, save } from '@tauri-apps/plugin-dialog';
import { get } from 'svelte/store';
import { validateBackup } from '../backup/schema';
import type { DocumentSession } from '../document/session';
import { TauriFileStore } from '../files/tauriFileStore';

const ASTUTE_FILTER = { name: 'Astute Money', extensions: ['astute'] };
const DEFAULT_FILE_NAME = 'My Money.astute';

const QUIT_PENDING_MESSAGE =
  "Some changes haven't reached the server yet. They're kept on this Mac and will be saved the next time you open the file while connected.";

/** Shows any error's message in a dialog. Never throws. */
export async function reportError(e: unknown): Promise<void> {
  const text = e instanceof Error && e.message ? e.message : String(e);
  console.error('Astute Money:', e);
  try {
    await message(text, { title: 'Astute Money', kind: 'error' });
  } catch (dialogError) {
    console.error('Astute Money: could not show the error dialog.', dialogError);
  }
}

/** Runs a session action, showing its error (if any) instead of letting it escape. */
export async function attempt(action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (e) {
    await reportError(e);
  }
}

export function newFileDialog(session: DocumentSession): Promise<void> {
  return attempt(async () => {
    const target = await save({ defaultPath: DEFAULT_FILE_NAME, filters: [ASTUTE_FILTER] });
    if (target) await session.createFile(target);
  });
}

export function openFileDialog(session: DocumentSession): Promise<void> {
  return attempt(async () => {
    const target = await open({ multiple: false, directory: false, filters: [ASTUTE_FILTER] });
    if (typeof target === 'string') await session.openFile(target);
  });
}

export function importBackupDialog(session: DocumentSession): Promise<void> {
  return attempt(async () => {
    const source = await open({
      multiple: false,
      directory: false,
      filters: [{ name: 'Astute Money backup', extensions: ['json'] }],
    });
    if (typeof source !== 'string') return;

    const text = await new TauriFileStore().readText(source);
    if (text === null) throw new Error("Couldn't read that file.");
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('The file is not valid JSON.');
    }
    const result = validateBackup(data);
    if (!result.ok) throw new Error(result.errors.join('\n'));

    const target = await save({ defaultPath: DEFAULT_FILE_NAME, filters: [ASTUTE_FILTER] });
    if (target) await session.importBackupTo(target, result.backup);
  });
}

export function saveAsDialog(session: DocumentSession): Promise<void> {
  return attempt(async () => {
    const target = await save({ defaultPath: DEFAULT_FILE_NAME, filters: [ASTUTE_FILTER] });
    if (target) await session.saveAs(target);
  });
}

export function revealCurrentFile(session: DocumentSession): Promise<void> {
  return attempt(async () => {
    const view = get(session.view);
    if (view.kind === 'open') await invoke('sys_reveal', { path: view.targetPath });
  });
}

/** Closes the file (the view returns to the welcome screen), telling the user if changes are still unsent. */
export function closeFileAction(session: DocumentSession): Promise<void> {
  return attempt(async () => {
    const { unsavedChanges } = await session.close();
    if (unsavedChanges) await message(QUIT_PENDING_MESSAGE, { title: 'Astute Money' });
  });
}
