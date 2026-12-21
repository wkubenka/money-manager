import { describe, expect, it } from 'vitest';
import { ACTION_LABELS, bannerView, menuCheckMessage } from './updateText';

describe('bannerView', () => {
  it('shows nothing when there is nothing to say', () => {
    expect(bannerView({ kind: 'none' })).toBeNull();
    expect(bannerView({ kind: 'hidden', version: '2.0.1' })).toBeNull();
  });

  it('describes each state the banner shows', () => {
    expect(bannerView({ kind: 'available', version: '2.0.1' })).toEqual({
      message: 'Astute Money 2.0.1 is available.',
      actions: ['later', 'update'],
      busy: false,
    });
    expect(bannerView({ kind: 'downloading', version: '2.0.1' })).toEqual({
      message: 'Downloading Astute Money 2.0.1…',
      actions: ['later', 'update'],
      busy: true,
    });
    expect(bannerView({ kind: 'failed', version: '2.0.1' })).toEqual({
      message: "Couldn't download the update.",
      actions: ['retry'],
      busy: false,
    });
    expect(bannerView({ kind: 'restarting', version: '2.0.1' })).toEqual({
      message: 'Installing Astute Money 2.0.1…',
      actions: [],
      busy: true,
    });
  });
});

describe('ACTION_LABELS', () => {
  it('labels the buttons', () => {
    expect(ACTION_LABELS).toEqual({
      later: 'Later',
      update: 'Update and restart',
      retry: 'Try again',
    });
  });
});

describe('menuCheckMessage', () => {
  it('words each menu check result', () => {
    expect(menuCheckMessage('found', '2.0.0')).toBeNull();
    expect(menuCheckMessage('upToDate', '2.0.0')).toBe("You're up to date. Astute Money 2.0.0.");
    expect(menuCheckMessage('failed', '2.0.0')).toBe(
      "Couldn't check for updates. Check your internet connection and try again.",
    );
    expect(menuCheckMessage('disabled', '2.0.0')).toBe('Updates are off in development builds.');
  });
});
