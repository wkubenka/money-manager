import { formatRelative } from '../format/relativeTime';
import type { OpenView } from '../document/sessionTypes';

export function statusText(view: OpenView, now: number): string {
  switch (view.saveState) {
    case 'pending':
    case 'saving':
      return 'Saving…';
    case 'offline':
      return "Can't reach server";
    case 'saved':
      return view.meta.lastSavedBy === null
        ? 'Saved'
        : `Saved · last saved on ${view.meta.lastSavedBy}, ${formatRelative(view.meta.lastSavedAt, now)}`;
  }
}
