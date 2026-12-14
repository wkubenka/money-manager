import { commitQueue } from './commitQueue';

export interface DraftCommits<F> {
	/**
	 * The stored values changed underneath the editor: its own save, a reload from the other Mac, "Open for editing".
	 * Fields nobody typed in take the new values.
	 */
	reload(next: F): void;
	/** Saves the draft if it changed. A commit asked for during a save runs once more afterwards, with the draft then. */
	commit(): Promise<void>;
}

/**
 * The bookkeeping of an editor that saves its draft as fields commit: what the draft was last filled with (from the
 * file, or by a save), which decides both what is unchanged and what a reload may refill.
 */
export function draftCommits<F>(options: {
	/** What the draft starts filled with. */
	filled: F;
	/** A copy of the draft as it is now. */
	getDraft: () => F;
	setDraft: (draft: F) => void;
	/** The draft after a reload: each field still showing what it was filled with takes the new value. */
	refill: (draft: F, filled: F, next: F) => F;
	/** Whether the draft has anything to save against what it was last filled with. */
	changed: (draft: F, filled: F) => boolean;
	/** A commit found nothing to save. */
	onUnchanged?: () => void;
	/** Checks and writes the draft; true once written. False (invalid, read-only, a failed write) changes nothing. */
	save: (draft: F) => Promise<boolean>;
	/** After a write, before any next save: the reload, which comes back through `reload`. */
	afterSave?: () => Promise<void> | void;
}): DraftCommits<F> {
	let filled = options.filled;
	const commit = commitQueue(async () => {
		const draft = options.getDraft();
		if (!options.changed(draft, filled)) {
			options.onUnchanged?.();
			return;
		}
		if (!(await options.save(draft))) return;
		// Until the reload lands the draft counts as filled with what was saved, so the reload replaces it unless typed over.
		filled = draft;
		await options.afterSave?.();
	});
	return {
		reload(next) {
			options.setDraft(options.refill(options.getDraft(), filled, next));
			filled = next;
		},
		commit
	};
}
