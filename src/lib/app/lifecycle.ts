import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { DocumentSession } from '../document/session';
import { attempt, closeFileAction } from './fileActions';

let quitting = false;

/** Writes back and releases the file, then exits. A second call while quitting does nothing. */
export async function quitApp(session: DocumentSession): Promise<void> {
  if (quitting) return;
  quitting = true;
  await closeFileAction(session);
  // Exit even if closing failed: the working copy keeps the changes, and a window that can't quit is worse.
  // Rust either exits or, for a Dock quit or logout that macOS is holding, tells macOS to go ahead.
  try {
    await invoke('quit_finished');
  } catch (e) {
    quitting = false;
    console.error('Astute Money: could not exit.', e);
  }
}

/**
 * Activity tracking, change checks on focus, and the quit flow (Cmd+Q, window close, Dock quit, logout).
 * `onActivity` runs after the session has noted each activity.
 */
export async function installLifecycle(session: DocumentSession, onActivity?: () => void): Promise<void> {
  const active = () => {
    session.noteActivity();
    onActivity?.();
  };
  window.addEventListener('pointerdown', active);
  window.addEventListener('keydown', active);

  const win = getCurrentWindow();
  await win.onFocusChanged(({ payload: focused }) => {
    if (!focused) return;
    active();
    void attempt(() => session.checkForChanges());
  });
  await win.onCloseRequested((event) => {
    event.preventDefault();
    void quitApp(session);
  });
  await listen('app://quit-requested', () => {
    void quitApp(session);
  });
  // Only now may Rust hold quits for us; until then (or if setup fails) it lets the app exit itself.
  await invoke('quit_ready');
}
