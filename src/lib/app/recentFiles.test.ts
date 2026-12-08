import { describe, expect, it } from 'vitest';
import { addRecent } from './recentFiles';

describe('addRecent', () => {
  it('puts newest first and removes duplicates', () => {
    expect(addRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
  });
  it('caps at 10', () => {
    const list = Array.from({ length: 10 }, (_, i) => `p${i}`);
    const out = addRecent(list, 'new');
    expect(out).toHaveLength(10);
    expect(out[0]).toBe('new');
    expect(out).not.toContain('p9');
  });
});
