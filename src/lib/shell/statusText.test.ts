import { describe, expect, it } from 'vitest';
import type { OpenView } from '../document/sessionTypes';
import { statusText } from './statusText';

const now = new Date(2026, 11, 7, 14, 32).getTime();

function view(over: Partial<OpenView>): OpenView {
  return {
    kind: 'open',
    targetPath: '/Volumes/x/My Money.astute',
    docId: 1,
    mode: 'editable',
    readOnlyReason: null,
    lockedBy: null,
    saveState: 'saved',
    meta: { saveCounter: 1, lastSavedBy: 'This Mac', lastSavedAt: new Date(now - 2 * 60_000).toISOString() },
    hasPendingChanges: false,
    server: null,
    notice: null,
    version: 0,
    ...over,
  };
}

describe('statusText', () => {
  it('shows who saved last and how long ago', () =>
    expect(statusText(view({}), now)).toBe('Saved · last saved on This Mac, 2 min ago'));
  it('shows plain Saved when nobody saved yet', () =>
    expect(statusText(view({ meta: { saveCounter: 0, lastSavedBy: null, lastSavedAt: null } }), now)).toBe('Saved'));
  it('shows Saving… while saving', () => expect(statusText(view({ saveState: 'saving' }), now)).toBe('Saving…'));
  it('shows Saving… while pending', () => expect(statusText(view({ saveState: 'pending' }), now)).toBe('Saving…'));
  it('shows offline', () => expect(statusText(view({ saveState: 'offline' }), now)).toBe("Can't reach server"));
  it('read-only with changes the other Mac is holding up says they are not saved', () => {
    expect(statusText(view({ saveState: 'held', lockedBy: 'Other Mac' }), now)).toBe('Not saved · open on Other Mac');
    expect(statusText(view({ saveState: 'held', lockedBy: null }), now)).toBe('Not saved · open on another Mac');
  });
});
