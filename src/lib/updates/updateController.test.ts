import { afterEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import type { FoundUpdate, UpdateSource } from './updateSource';
import {
  UPDATE_CHECK_INTERVAL_MS,
  UpdateController,
  type UpdateControllerDeps,
  type UpdateState,
} from './updateController';

function setup(opts: { enabled?: boolean } = {}) {
  const calls: string[] = [];
  const update = {
    version: '2.0.1',
    download: vi.fn(async () => {
      calls.push('download');
    }),
    install: vi.fn(async () => {
      calls.push('install');
    }),
  } satisfies FoundUpdate;
  const check = vi.fn<() => Promise<FoundUpdate | null>>(async () => update);
  const source: UpdateSource = { check };
  const deps: UpdateControllerDeps = {
    source,
    enabled: opts.enabled ?? true,
    closeFile: vi.fn(async () => {
      calls.push('closeFile');
    }),
    relaunch: vi.fn(async () => {
      calls.push('relaunch');
    }),
  };
  const controller = new UpdateController(deps);
  return { controller, update, check, calls };
}

const AVAILABLE: UpdateState = { kind: 'available', version: '2.0.1' };
const FAILED: UpdateState = { kind: 'failed', version: '2.0.1' };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('UpdateController', () => {
  it('starts with nothing found', () => {
    const { controller } = setup();
    expect(get(controller.state)).toEqual({ kind: 'none' });
  });

  it('an automatic check that finds an update makes it available', async () => {
    const { controller } = setup();
    await controller.checkAutomatically();
    expect(get(controller.state)).toEqual(AVAILABLE);
  });

  it('an automatic check that fails says nothing', async () => {
    const { controller, check } = setup();
    check.mockRejectedValue(new Error('offline'));
    await expect(controller.checkAutomatically()).resolves.toBeUndefined();
    expect(get(controller.state)).toEqual({ kind: 'none' });
  });

  it('does not check when disabled', async () => {
    const { controller, check } = setup({ enabled: false });
    await controller.checkAutomatically();
    expect(check).not.toHaveBeenCalled();
    expect(await controller.checkFromMenu()).toBe('disabled');
    expect(check).not.toHaveBeenCalled();
  });

  it('Later hides the update for the rest of the run', async () => {
    const { controller } = setup();
    await controller.checkAutomatically();
    controller.later();
    await controller.checkAutomatically();
    expect(get(controller.state)).toEqual({ kind: 'hidden', version: '2.0.1' });
  });

  it('a menu check brings a hidden update back', async () => {
    const { controller } = setup();
    await controller.checkAutomatically();
    controller.later();
    expect(await controller.checkFromMenu()).toBe('found');
    expect(get(controller.state)).toEqual(AVAILABLE);
  });

  it('a menu check reports up to date', async () => {
    const { controller, check } = setup();
    check.mockResolvedValue(null);
    expect(await controller.checkFromMenu()).toBe('upToDate');
    expect(get(controller.state)).toEqual({ kind: 'none' });
  });

  it('a menu check that fails leaves the banner alone', async () => {
    const { controller, check } = setup();
    await controller.checkAutomatically();
    check.mockRejectedValue(new Error('offline'));
    expect(await controller.checkFromMenu()).toBe('failed');
    expect(get(controller.state)).toEqual(AVAILABLE);
  });

  it('update and restart downloads, closes the file, installs, then relaunches', async () => {
    const { controller, calls } = setup();
    const seen: string[] = [];
    controller.state.subscribe((s) => seen.push(s.kind));
    await controller.checkAutomatically();
    await controller.updateAndRestart();
    expect(calls).toEqual(['download', 'closeFile', 'install', 'relaunch']);
    expect(seen.indexOf('downloading')).toBeGreaterThan(-1);
    expect(seen.indexOf('restarting')).toBeGreaterThan(seen.indexOf('downloading'));
  });

  it('a failed download leaves the file open and shows the failure', async () => {
    const { controller, update, calls } = setup();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    update.download.mockImplementation(async () => {
      calls.push('download');
      throw new Error('boom');
    });
    await controller.checkAutomatically();
    await controller.updateAndRestart();
    expect(calls).toEqual(['download']);
    expect(get(controller.state)).toEqual(FAILED);
    expect(err).toHaveBeenCalled();
  });

  it('a failed install shows the failure without relaunching', async () => {
    const { controller, update, calls } = setup();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    update.install.mockImplementation(async () => {
      calls.push('install');
      throw new Error('boom');
    });
    await controller.checkAutomatically();
    await controller.updateAndRestart();
    expect(calls).toEqual(['download', 'closeFile', 'install']);
    expect(get(controller.state)).toEqual(FAILED);
    expect(err).toHaveBeenCalled();
  });

  it('Try again after a failed download starts over', async () => {
    const { controller, update, calls } = setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    update.download.mockImplementationOnce(async () => {
      calls.push('download');
      throw new Error('boom');
    });
    await controller.checkAutomatically();
    await controller.updateAndRestart();
    await controller.updateAndRestart();
    expect(calls).toEqual(['download', 'download', 'closeFile', 'install', 'relaunch']);
  });

  it('a second click while downloading does nothing', async () => {
    const { controller, update, calls } = setup();
    const gate = deferred();
    update.download.mockImplementation(async () => {
      calls.push('download');
      await gate.promise;
    });
    await controller.checkAutomatically();
    const first = controller.updateAndRestart();
    const second = controller.updateAndRestart();
    gate.resolve();
    await Promise.all([first, second]);
    expect(update.download).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['download', 'closeFile', 'install', 'relaunch']);
  });

  it('a check that lands mid-download leaves the banner alone', async () => {
    const { controller, update, check } = setup();
    const gate = deferred();
    update.download.mockImplementation(async () => {
      await gate.promise;
    });
    await controller.checkAutomatically();
    const run = controller.updateAndRestart();
    await controller.checkAutomatically();
    expect(await controller.checkFromMenu()).toBe('found');
    expect(check).toHaveBeenCalledTimes(1);
    expect(get(controller.state)).toEqual({ kind: 'downloading', version: '2.0.1' });
    gate.resolve();
    await run;
  });

  // Start a check that stays pending, then start the update while it waits.
  async function checkPendingDuringDownload() {
    const s = setup();
    const gate = deferred();
    s.update.download.mockImplementation(async () => {
      await gate.promise;
    });
    await s.controller.checkAutomatically();
    let resolveCheck!: (u: FoundUpdate | null) => void;
    let rejectCheck!: (e: unknown) => void;
    s.check.mockImplementationOnce(
      () =>
        new Promise<FoundUpdate | null>((res, rej) => {
          resolveCheck = res;
          rejectCheck = rej;
        }),
    );
    return {
      ...s,
      gate,
      resolveCheck: (u: FoundUpdate | null) => resolveCheck(u),
      rejectCheck: (e: unknown) => rejectCheck(e),
    };
  }
  const DOWNLOADING: UpdateState = { kind: 'downloading', version: '2.0.1' };

  it.each([
    ['a found update', true],
    ['nothing', false],
  ])('an automatic check that resolves with %s mid-download leaves the banner alone', async (_n, found) => {
    const s = await checkPendingDuringDownload();
    const checking = s.controller.checkAutomatically();
    const run = s.controller.updateAndRestart();
    expect(get(s.controller.state)).toEqual(DOWNLOADING);
    s.resolveCheck(found ? s.update : null);
    await checking;
    expect(get(s.controller.state)).toEqual(DOWNLOADING);
    expect(s.update.download).toHaveBeenCalledTimes(1);
    s.gate.resolve();
    await run;
  });

  it.each([
    ['a found update', true],
    ['nothing', false],
  ])('a menu check that resolves with %s mid-download returns found', async (_n, found) => {
    const s = await checkPendingDuringDownload();
    const checking = s.controller.checkFromMenu();
    const run = s.controller.updateAndRestart();
    s.resolveCheck(found ? s.update : null);
    expect(await checking).toBe('found');
    expect(get(s.controller.state)).toEqual(DOWNLOADING);
    expect(s.update.download).toHaveBeenCalledTimes(1);
    s.gate.resolve();
    await run;
  });

  it('a menu check that fails mid-download returns found', async () => {
    const s = await checkPendingDuringDownload();
    const checking = s.controller.checkFromMenu();
    const run = s.controller.updateAndRestart();
    s.rejectCheck(new Error('offline'));
    expect(await checking).toBe('found');
    expect(get(s.controller.state)).toEqual(DOWNLOADING);
    s.gate.resolve();
    await run;
  });

  it('automatic checks leave a failed download alone', async () => {
    const { controller, update } = setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    update.download.mockRejectedValue(new Error('boom'));
    await controller.checkAutomatically();
    await controller.updateAndRestart();
    await controller.checkAutomatically();
    expect(get(controller.state)).toEqual(FAILED);
  });

  it('checks at launch and every 6 hours until stopped', async () => {
    vi.useFakeTimers();
    const { controller, check } = setup();
    const stop = controller.startAutomaticChecks();
    expect(check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL_MS);
    expect(check).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL_MS);
    expect(check).toHaveBeenCalledTimes(2);
  });
});
