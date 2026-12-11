import Sortable from 'sortablejs';
import type { Action } from 'svelte/action';

/** A copy of `list` with the item at `from` moved to index `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export interface SortableParams {
  ids: number[];
  handle: string;
  disabled: boolean;
  onreorder: (ids: number[]) => void;
}

/**
 * Drag-to-reorder for the children of a keyed `{#each}`. Sortable moves the DOM node while dragging; on drop we put
 * it back so Svelte still owns the DOM, and report the new id order for the page to save.
 */
export const sortable: Action<HTMLElement, SortableParams> = (node, params) => {
  let current = params;
  let nextSibling: Node | null = null;

  const instance = Sortable.create(node, {
    handle: current.handle,
    animation: 150,
    ghostClass: 'opacity-30',
    disabled: current.disabled,
    onStart(evt) {
      nextSibling = evt.item.nextSibling;
    },
    onEnd(evt) {
      evt.from.insertBefore(evt.item, nextSibling);
      const { oldIndex, newIndex } = evt;
      if (oldIndex !== undefined && newIndex !== undefined && oldIndex !== newIndex) {
        current.onreorder(moveItem(current.ids, oldIndex, newIndex));
      }
    },
  });

  return {
    update(next) {
      current = next;
      instance.option('disabled', next.disabled);
    },
    destroy() {
      instance.destroy();
    },
  };
};
