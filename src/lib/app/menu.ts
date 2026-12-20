import { getVersion } from '@tauri-apps/api/app';
import { Menu, MenuItem, Submenu } from '@tauri-apps/api/menu';
import { message } from '@tauri-apps/plugin-dialog';
import type { DocumentSession } from '../document/session';
import { PluginSettings } from '../settings/pluginSettings';
import type { UpdateController } from '../updates/updateController';
import { menuCheckMessage } from '../updates/updateText';
import {
  attempt,
  closeFileAction,
  newFileDialog,
  openFileDialog,
  revealCurrentFile,
  saveAsDialog,
} from './fileActions';
import { quitApp } from './lifecycle';
import { readRecentFiles, recentLabels } from './recentFiles';

/** Builds the native menu, and keeps Open Recent and the file-specific items current as the view changes. */
export async function installAppMenu(session: DocumentSession, updates: UpdateController): Promise<void> {
  const settings = new PluginSettings();

  // Every menu action counts as activity, and none of them may fail silently.
  const run = (action: () => Promise<unknown>) => () => {
    session.noteActivity();
    void attempt(action);
  };
  const item = (text: string, action: () => Promise<unknown>, accelerator?: string, enabled = true) =>
    MenuItem.new({ text, accelerator, enabled, action: run(action) });

  const quit = await MenuItem.new({
    text: 'Quit Astute Money',
    accelerator: 'CmdOrCtrl+Q',
    action: () => {
      session.noteActivity();
      void quitApp(session);
    },
  });
  const checkForUpdates = await item('Check for Updates…', async () => {
    const result = await updates.checkFromMenu();
    const text = menuCheckMessage(result, await getVersion());
    if (text !== null) await message(text, { title: 'Astute Money', kind: result === 'failed' ? 'error' : 'info' });
  });
  const appMenu = await Submenu.new({
    text: 'Astute Money',
    items: [
      { item: { About: null } },
      checkForUpdates,
      { item: 'Separator' },
      { item: 'Hide' },
      { item: 'HideOthers' },
      { item: 'ShowAll' },
      { item: 'Separator' },
      quit,
    ],
  });

  const recent = await Submenu.new({ text: 'Open Recent', items: [] });
  const saveAs = await item('Save As…', () => saveAsDialog(session), 'CmdOrCtrl+Shift+S', false);
  const reveal = await item('Show in Finder', () => revealCurrentFile(session), undefined, false);
  const reconnect = await item('Reconnect to Server', () => session.reconnect(), undefined, false);
  const close = await item('Close File', () => closeFileAction(session), 'CmdOrCtrl+W', false);
  const fileMenu = await Submenu.new({
    text: 'File',
    items: [
      await item('New…', () => newFileDialog(session), 'CmdOrCtrl+N'),
      await item('Open…', () => openFileDialog(session), 'CmdOrCtrl+O'),
      recent,
      { item: 'Separator' },
      saveAs,
      reveal,
      reconnect,
      { item: 'Separator' },
      close,
    ],
  });

  const editMenu = await Submenu.new({
    text: 'Edit',
    items: [
      { item: 'Undo' },
      { item: 'Redo' },
      { item: 'Separator' },
      { item: 'Cut' },
      { item: 'Copy' },
      { item: 'Paste' },
      { item: 'SelectAll' },
    ],
  });
  const windowMenu = await Submenu.new({ text: 'Window', items: [{ item: 'Minimize' }] });

  const menu = await Menu.new({ items: [appMenu, fileMenu, editMenu, windowMenu] });
  await menu.setAsAppMenu();

  async function rebuildRecent(): Promise<void> {
    const paths = await readRecentFiles(settings);
    for (const old of await recent.items()) await recent.remove(old);
    if (paths.length === 0) {
      await recent.append(await MenuItem.new({ text: 'No Recent Files', enabled: false }));
      return;
    }
    const labels = recentLabels(paths);
    for (const [i, path] of paths.entries()) {
      await recent.append(await item(labels[i], () => session.openFile(path)));
    }
  }

  // Menu updates are chained so a quick succession of view changes can't interleave their rebuilds.
  let chain: Promise<void> = Promise.resolve();
  let shownPath: string | null | undefined;
  let fileOpen: boolean | undefined;

  session.view.subscribe((view) => {
    const path = 'targetPath' in view ? view.targetPath : null;
    const isOpen = view.kind === 'open';
    chain = chain
      .then(async () => {
        if (shownPath === undefined || (path !== null && path !== shownPath)) await rebuildRecent();
        shownPath = path ?? shownPath ?? null;
        if (isOpen !== fileOpen) {
          fileOpen = isOpen;
          await Promise.all([saveAs, reveal, reconnect, close].map((i) => i.setEnabled(isOpen)));
        }
      })
      .catch((e) => console.error('Astute Money: could not update the menu.', e));
  });
}
