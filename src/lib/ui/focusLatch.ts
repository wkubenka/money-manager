/** A panel that the rules say to show stays up while keyboard focus is inside it. */
export function shown(ruleVisible: boolean, focusInside: boolean): boolean {
	return ruleVisible || focusInside;
}

/** True for a `focusout` whose next target (`relatedTarget`) is outside the container, or nowhere. */
export function focusLeft(next: Node | null, container: { contains(node: Node | null): boolean }): boolean {
	return next === null || !container.contains(next);
}
