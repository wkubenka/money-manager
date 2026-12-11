import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { moveItem } from './sortable';

describe('moveItem', () => {
  it('moves an item to a new position', () => {
    expect(moveItem([1, 2, 3], 2, 0)).toEqual([3, 1, 2]);
    expect(moveItem([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(moveItem([1, 2, 3], 1, 1)).toEqual([1, 2, 3]);
  });

  it('does not change the input', () => {
    const list = [1, 2, 3];
    moveItem(list, 0, 2);
    expect(list).toEqual([1, 2, 3]);
  });
});

describe('the app window', () => {
  // Tauri's file-drop handler answers every drag itself, so the page never gets dragover or drop and a dragged row
  // springs back. Drag-to-reorder needs the page to handle drag and drop.
  it('leaves drag and drop to the page', () => {
    const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
    expect(config.app.windows).toHaveLength(1);
    expect(config.app.windows[0].dragDropEnabled).toBe(false);
  });
});
