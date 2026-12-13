import { readonly, writable } from 'svelte/store';

const edits = writable(0);

/** Counts this window's own writes that can change the sidebar (adding or removing an account). */
export const localEdits = readonly(edits);

export function noteLocalEdit(): void {
	edits.update((n) => n + 1);
}
