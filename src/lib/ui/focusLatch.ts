/**
 * A panel that the rules say to show stays up while keyboard focus is inside it, and while it shows an error: leaving
 * a bad value must not take the message and the typed value away with the panel.
 */
export function shown(ruleVisible: boolean, focusInside: boolean, showingErrors: boolean): boolean {
	return ruleVisible || focusInside || showingErrors;
}

/** True for a `focusout` whose next target (`relatedTarget`) is outside the container, or nowhere. */
export function focusLeft(next: Node | null, container: { contains(node: Node | null): boolean }): boolean {
	return next === null || !container.contains(next);
}
