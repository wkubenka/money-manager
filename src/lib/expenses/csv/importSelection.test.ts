import { describe, expect, it } from 'vitest';
import { openMigratedDb } from '../../testing/migratedDb';
import { addExpenseAccount } from '../expenseAccounts';
import type { ExpenseRow } from '../expenses';
import { ALREADY_IMPORTED, buildReview, importReviewed, type ImportReview, type NewImportRow } from './importReview';
import { chosen, listedRows, selectEverything, setListed, setMatch, type ImportSelection } from './importSelection';

const row = (merchant: string): NewImportRow => ({
	date: '2026-02-01',
	merchant,
	cents: 550,
	referenceNumber: `ref-${merchant}`,
	category: null
});
const match = (merchant: string, newRowsBefore: number) => ({
	expenseId: newRowsBefore + 1,
	expenseMerchant: 'Mine',
	expenseDate: '2026-01-30',
	row: row(merchant),
	newRowsBefore
});
/** The file, in order: M1, A, M2, M3, B. */
const review: ImportReview = {
	newRows: [row('A'), row('B')],
	matches: [match('M1', 0), match('M2', 1), match('M3', 1)],
	feedback: null
};

const listed = (s: ImportSelection) => listedRows(review, s).map((l) => `${l.row.merchant}${l.on ? '' : ' off'}`);
const taken = (s: ImportSelection) => {
	const { rows, matches } = chosen(review, s);
	return { rows: rows.map((r) => r.merchant), matches: matches.map((m) => m.row.merchant) };
};
const setOne = (s: ImportSelection, merchant: string, on: boolean) =>
	setListed(
		s,
		listedRows(review, s).filter((l) => l.row.merchant === merchant),
		on
	);

describe('import selection', () => {
	it('starts with everything ticked', () => {
		const s = selectEverything(review);
		expect(listed(s)).toEqual(['A', 'B']);
		expect(taken(s)).toEqual({ rows: ['A', 'B'], matches: ['M1', 'M2', 'M3'] });
	});

	it("lists an unticked match's row as new, where it is in the file", () => {
		let s = selectEverything(review);
		s = setMatch(s, 2, false);
		s = setMatch(s, 0, false);
		expect(listed(s)).toEqual(['M1', 'A', 'M3', 'B']);
		s = setMatch(s, 1, false);
		expect(listed(s)).toEqual(['M1', 'A', 'M2', 'M3', 'B']);
		expect(taken(s)).toEqual({ rows: ['M1', 'A', 'M2', 'M3', 'B'], matches: [] });
	});

	it('ticking the match again takes its row back out, so it is imported once', () => {
		const s = setMatch(setMatch(selectEverything(review), 1, false), 1, true);
		expect(listed(s)).toEqual(['A', 'B']);
		expect(taken(s)).toEqual({ rows: ['A', 'B'], matches: ['M1', 'M2', 'M3'] });
	});

	it('a row unticked in both places is not imported', () => {
		const s = setOne(setMatch(selectEverything(review), 1, false), 'M2', false);
		expect(listed(s)).toEqual(['A', 'M2 off', 'B']);
		expect(taken(s)).toEqual({ rows: ['A', 'B'], matches: ['M1', 'M3'] });
	});

	it('an unticked match always lists its row ticked', () => {
		let s = selectEverything(review);
		s = setListed(s, listedRows(review, s), false);
		s = setMatch(s, 1, false);
		expect(listed(s)).toEqual(['A off', 'M2', 'B off']);
		s = setListed(s, listedRows(review, s), false);
		s = setMatch(setMatch(s, 1, true), 1, false);
		expect(listed(s)).toEqual(['A off', 'M2', 'B off']);
	});

	it('ticks one row, or all that are listed, without changing the state it was given', () => {
		const before = setMatch(selectEverything(review), 1, false);
		expect(listed(setOne(before, 'A', false))).toEqual(['A off', 'M2', 'B']);
		const none = setListed(before, listedRows(review, before), false);
		expect(listed(none)).toEqual(['A off', 'M2 off', 'B off']);
		expect(listed(setListed(none, listedRows(review, none), true))).toEqual(['A', 'M2', 'B']);
		expect(listed(before)).toEqual(['A', 'M2', 'B']);
	});

	it('gives each listed row a key that stays its own', () => {
		const s = setMatch(selectEverything(review), 0, false);
		const keyOf = (state: ImportSelection, merchant: string) =>
			listedRows(review, state).find((l) => l.row.merchant === merchant)?.key;
		expect(keyOf(s, 'A')).toBe(keyOf(selectEverything(review), 'A'));
		const keys = listedRows(review, s).map((l) => l.key);
		expect(new Set(keys).size).toBe(keys.length);
	});

	it('importing an unticked match stores the row, leaves the hand entry, and is not offered again', async () => {
		const { db, dispose } = await openMigratedDb();
		try {
			const account = await addExpenseAccount(db, 'Checking');
			await db.execute(
				"INSERT INTO expenses (expense_account_id, merchant, amount, date, is_imported) VALUES (?, 'Coffee', 550, '2026-01-30', 0)",
				[account]
			);
			const { category: _, ...csvRow } = row('Starbucks');
			const parsed = {
				ok: true as const,
				columns: { date: 0, merchant: 1, amount: 2, reference: null, status: null },
				rows: [csvRow],
				passedFilters: 1,
				unreadableDates: 0
			};
			const built = await buildReview(db, account, parsed);
			const { rows, matches } = chosen(built, setMatch(selectEverything(built), 0, false));
			expect(await importReviewed(db, account, rows, matches)).toEqual({ imported: 1, matched: 0, skipped: 0 });

			expect(await db.select<ExpenseRow>('SELECT * FROM expenses ORDER BY id')).toMatchObject([
				{ merchant: 'Coffee', is_imported: 0, reference_number: null },
				{ merchant: 'Starbucks', amount: 550, date: '2026-02-01', is_imported: 1, reference_number: 'ref-Starbucks' }
			]);
			const again = await buildReview(db, account, parsed);
			expect(again).toEqual({ newRows: [], matches: [], feedback: ALREADY_IMPORTED });
		} finally {
			await dispose();
		}
	});
});
