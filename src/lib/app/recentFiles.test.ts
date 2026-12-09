import { describe, expect, it } from 'vitest';
import { MemorySettings } from '../testing/memorySettings';
import { addRecent, folderLabel, readRecentFiles, recentLabels } from './recentFiles';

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

describe('recentLabels', () => {
  it('shows just the file name when names are unique', () => {
    expect(recentLabels(['/Users/me/Documents/My Money.astute', '/Volumes/OMV/Taxes.astute'])).toEqual([
      'My Money.astute',
      'Taxes.astute',
    ]);
  });

  it('adds the folder to files that share a name', () => {
    expect(
      recentLabels([
        '/Volumes/OMV/Documents/Financial/My Money.astute',
        '/Users/me/Documents/My Money.astute',
        '/Volumes/OMV/Taxes.astute',
      ]),
    ).toEqual(['My Money.astute — Financial', 'My Money.astute — Documents', 'Taxes.astute']);
  });

  it('adds the whole folder path when the folder names match too', () => {
    expect(recentLabels(['/Volumes/OMV/Documents/My Money.astute', '/Users/me/Documents/My Money.astute'])).toEqual([
      'My Money.astute — /Volumes/OMV/Documents',
      'My Money.astute — /Users/me/Documents',
    ]);
  });
});

describe('folderLabel', () => {
  it('shows the folder with the home folder as ~', () => {
    expect(folderLabel('/Users/me/Documents/My Money.astute', '/Users/me')).toBe('~/Documents');
  });

  it('shows other folders in full', () => {
    expect(folderLabel('/Volumes/OMV/Documents/Financial/My Money.astute', '/Users/me')).toBe(
      '/Volumes/OMV/Documents/Financial',
    );
  });

  it('does not shorten a folder that only starts with the home folder name', () => {
    expect(folderLabel('/Users/meg/My Money.astute', '/Users/me')).toBe('/Users/meg');
  });

  it('shows the folder in full when the home folder is unknown', () => {
    expect(folderLabel('/Users/me/My Money.astute', null)).toBe('/Users/me');
  });
});

describe('readRecentFiles', () => {
  it('returns the saved paths, newest first', async () => {
    const settings = new MemorySettings();
    await settings.set('recentFiles', ['/a.astute', '/b.astute']);
    expect(await readRecentFiles(settings)).toEqual(['/a.astute', '/b.astute']);
  });

  it('returns an empty list when nothing is saved or the setting is damaged', async () => {
    expect(await readRecentFiles(new MemorySettings())).toEqual([]);
    const settings = new MemorySettings();
    await settings.set('recentFiles', ['/a.astute', 7, null]);
    expect(await readRecentFiles(settings)).toEqual(['/a.astute']);
    await settings.set('recentFiles', 'not a list');
    expect(await readRecentFiles(settings)).toEqual([]);
  });
});
