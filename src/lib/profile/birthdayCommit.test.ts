import { describe, expect, it, vi } from 'vitest';
import { birthdayCommitHandlers } from './birthdayCommit';

const key = (k: string) => ({ key: k }) as KeyboardEvent;

describe('birthdayCommitHandlers', () => {
	it('has no change handler, so a keystroke-level change event cannot save a partial year', () => {
		const commit = vi.fn();
		const handlers = birthdayCommitHandlers(commit) as Record<string, unknown>;
		expect(handlers.onchange).toBeUndefined();
		expect(commit).not.toHaveBeenCalled();
	});

	it('saves on blur', () => {
		const commit = vi.fn();
		birthdayCommitHandlers(commit).onblur();
		expect(commit).toHaveBeenCalledTimes(1);
	});

	it('saves on Enter only', () => {
		const commit = vi.fn();
		const { onkeydown } = birthdayCommitHandlers(commit);
		onkeydown(key('1'));
		onkeydown(key('Tab'));
		expect(commit).not.toHaveBeenCalled();
		onkeydown(key('Enter'));
		expect(commit).toHaveBeenCalledTimes(1);
	});
});
