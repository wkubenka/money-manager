/**
 * Handlers for the Birthday field: it commits on blur and Enter only, once the whole date is typed. (It was a native
 * date input, whose segmented control can fire `change` on keystrokes that pass through dates like 0001.)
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
