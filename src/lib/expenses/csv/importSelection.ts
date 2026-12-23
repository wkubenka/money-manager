import type { ImportMatch, ImportReview, NewImportRow } from './importReview';

/** What's ticked in a review, by index into its lists. Functions here return new state and never change theirs. */
export interface ImportSelection {
	/** The new rows. */
	rowOn: boolean[];
	/** The matches. An unticked one lists its bank row as new. */
	matchOn: boolean[];
	/** The bank rows of unticked matches; means nothing while the match is ticked. */
	unmatchedOn: boolean[];
}

/** A row of the New transactions table: one of the new rows, or the bank row of an unticked match. */
export interface ListedRow {
	key: string;
	row: NewImportRow;
	on: boolean;
	from: 'row' | 'match';
	/** Its index in the review's `newRows` or `matches`, whichever `from` says. */
	index: number;
}

export function selectEverything(review: ImportReview): ImportSelection {
	return {
		rowOn: review.newRows.map(() => true),
		matchOn: review.matches.map(() => true),
		unmatchedOn: review.matches.map(() => true)
	};
}

/** The New transactions table, in the file's order. */
export function listedRows(review: ImportReview, s: ImportSelection): ListedRow[] {
	const unmatched = review.matches
		.map((match, index) => ({ match, index }))
		.filter(({ index }) => !s.matchOn[index]);
	const unmatchedAt = (newRowsBefore: number): ListedRow[] =>
		unmatched
			.filter(({ match }) => match.newRowsBefore === newRowsBefore)
			.map(({ match, index }) => ({
				key: `match-${index}`,
				row: match.row,
				on: s.unmatchedOn[index],
				from: 'match',
				index
			}));
	return [
		...review.newRows.flatMap((row, index): ListedRow[] => [
			...unmatchedAt(index),
			{ key: `row-${index}`, row, on: s.rowOn[index], from: 'row', index }
		]),
		...unmatchedAt(review.newRows.length)
	];
}

/** Ticks or unticks a match. Unticked, its bank row is always listed ticked, whatever it was before. */
export function setMatch(s: ImportSelection, index: number, on: boolean): ImportSelection {
	return {
		...s,
		matchOn: s.matchOn.map((was, i) => (i === index ? on : was)),
		unmatchedOn: s.unmatchedOn.map((was, i) => i === index || was)
	};
}

/** Ticks or unticks the listed rows it's given: one of them, or all. */
export function setListed(s: ImportSelection, listed: ListedRow[], on: boolean): ImportSelection {
	const rowOn = [...s.rowOn];
	const unmatchedOn = [...s.unmatchedOn];
	for (const { from, index } of listed) (from === 'row' ? rowOn : unmatchedOn)[index] = on;
	return { ...s, rowOn, unmatchedOn };
}

/** What Import writes: every ticked row, and every ticked match. */
export function chosen(review: ImportReview, s: ImportSelection): { rows: NewImportRow[]; matches: ImportMatch[] } {
	return {
		rows: listedRows(review, s)
			.filter((listed) => listed.on)
			.map((listed) => listed.row),
		matches: review.matches.filter((_, index) => s.matchOn[index])
	};
}
