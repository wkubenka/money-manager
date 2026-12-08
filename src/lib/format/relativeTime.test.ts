import { describe, expect, it } from 'vitest';
import { formatRelative } from './relativeTime';

const now = new Date(2026, 11, 7, 14, 32).getTime();
const ago = (ms: number) => new Date(now - ms).toISOString();
const MIN = 60_000;
const HR = 60 * MIN;

describe('formatRelative', () => {
  it('says never for null', () => expect(formatRelative(null, now)).toBe('never'));
  it('says just now under a minute', () => expect(formatRelative(ago(30_000), now)).toBe('just now'));
  it('says just now for a future timestamp', () => expect(formatRelative(ago(-5 * MIN), now)).toBe('just now'));
  it('counts minutes', () => expect(formatRelative(ago(2 * MIN + 5000), now)).toBe('2 min ago'));
  it('counts hours', () => expect(formatRelative(ago(3 * HR + 10 * MIN), now)).toBe('3 hr ago'));
  it('shows the date after a day', () => expect(formatRelative(ago(2 * 24 * HR), now)).toBe('Dec 5'));
  it('adds the year in another year', () =>
    expect(formatRelative(new Date(2025, 11, 7, 9, 0).toISOString(), now)).toBe('Dec 7, 2025'));
});
