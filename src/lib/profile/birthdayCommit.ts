/**
 * Handlers for the Birthday date field. WebKit's segmented date control can fire `change` on every keystroke that
 * leaves a valid date (typing 1990 passes through 0001), so the birthday commits on blur and Enter only.
 */
export function birthdayCommitHandlers(commit: () => void): {
	onblur: () => void;
	onkeydown: (event: KeyboardEvent) => void;
} {
	return {
		onblur: () => commit(),
		onkeydown: (event) => {
			if (event.key === 'Enter') commit();
		}
	};
}
