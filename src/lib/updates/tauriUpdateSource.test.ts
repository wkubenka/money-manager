import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TauriUpdateSource } from './tauriUpdateSource';

/** The timeouts the updater plugin is sent, by command. Without one, it waits on a stalled connection forever. */
let timeouts: Record<string, unknown>;

beforeEach(() => {
  timeouts = {};
  vi.stubGlobal('window', globalThis);
  mockIPC((cmd, args) => {
    timeouts[cmd] = (args as { timeout?: unknown }).timeout;
    if (cmd === 'plugin:updater|check') return { rid: 1, currentVersion: '2.0.0', version: '2.0.1', rawJson: {} };
    return 2;
  });
});

afterEach(() => {
  clearMocks();
  vi.unstubAllGlobals();
});

describe('TauriUpdateSource', () => {
  it('gives up on a check after 30 seconds', async () => {
    await new TauriUpdateSource().check();
    expect(timeouts['plugin:updater|check']).toBe(30_000);
  });

  it('gives up on a download after 5 minutes', async () => {
    const update = await new TauriUpdateSource().check();
    await update?.download();
    expect(timeouts['plugin:updater|download']).toBe(300_000);
  });
});
