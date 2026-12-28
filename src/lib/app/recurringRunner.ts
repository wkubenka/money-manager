import { get } from 'svelte/store';
import { DocumentChangedError, ReadOnlyError } from '../document/errors';
import type { DocumentSession } from '../document/session';
import { addDue } from '../expenses/recurring';
import { localToday, type Ymd } from '../format/dates';

/**
 * Adds due recurring expenses: when a file becomes editable or reloads, and at the first use on a new day. Never from
 * a timer: while the app is idle its lock is let go, and a write would take the file back from another Mac.
 * On a new day it also reloads the pages, so they show the right month.
 */
export class RecurringRunner {
  /** The day the open file was last checked; null if it still needs a check. */
  private checkedDay: Ymd | null = null;
  /** The day the pages last loaded for. */
  private shownDay: Ymd;
  /** The view last seen open: a different document, data or mode needs a new check. */
  private lastView: string | null = null;
  private checks: Promise<void> = Promise.resolve();

  constructor(
    private readonly session: DocumentSession,
    private readonly today: () => Ymd = () => localToday(),
  ) {
    this.shownDay = today();
  }

  /** Watches the session until the returned function is called. */
  start(): () => void {
    return this.session.view.subscribe((view) => {
      const key = view.kind === 'open' ? `${view.docId}#${view.version}#${view.mode}` : null;
      if (key === this.lastView) return;
      this.lastView = key;
      if (key === null) return;
      this.checkedDay = null;
      this.queueCheck();
    });
  }

  /** The person is here. Call it after the session's own `noteActivity`, which takes an idle file back. */
  noteActivity(): void {
    if (this.lastView !== null && this.checkedDay !== this.today()) this.queueCheck();
  }

  /** Resolves once every check asked for so far, and any they cause, is done. */
  async settled(): Promise<void> {
    let last: Promise<void>;
    do {
      last = this.checks;
      await last;
    } while (last !== this.checks);
  }

  private queueCheck(): void {
    this.checks = this.checks.then(() => this.check());
  }

  private async check(): Promise<void> {
    // An open, reload or resume under way finishes first, so what follows is about the file it ends with.
    await this.session.settled();
    const view = get(this.session.view);
    if (view.kind !== 'open') return;
    const day = this.today();
    let added = 0;
    if (view.mode === 'editable') {
      // The poll that loads another Mac's save can let go of the lock too. The next use wakes the file and checks again.
      if (this.session.isIdle()) return;
      try {
        added = await addDue(this.session.pinnedDb(), day);
        this.checkedDay = day;
      } catch (e) {
        // The file closed, switched or went read-only meanwhile: its next view asks for its own check.
        if (!(e instanceof ReadOnlyError || e instanceof DocumentChangedError)) {
          console.error('Astute Money: adding recurring expenses failed.', e);
        }
      }
    } else {
      this.checkedDay = day;
    }
    if (added === 0 && day === this.shownDay) return;
    // Set first: the reload is a new view, which asks for another check.
    this.shownDay = day;
    this.session.refreshPages();
  }
}
