import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMigratedDb } from '../../testing/migratedDb';
import type { NodeDbDriver } from '../../testing/nodeDriver';
import { addExpenseAccount } from '../expenseAccounts';
import { ACCOUNT_GONE, ExpenseRuleError, type ExpenseRow } from '../expenses';
import { unreadableDatesText } from '../expensesView';
import { ALREADY_IMPORTED, NO_TRANSACTIONS, buildReview, importReviewed, type ImportMatch, type NewImportRow } from './importReview';
import type { CsvRow, ParsedCsv } from './parseBankCsv';

let db: NodeDbDriver;
let dispose: () => Promise<void>;
let acct: number;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
	acct = await addExpenseAccount(db, 'Checking');
});
afterEach(async () => {
	await dispose();
});

const COLUMNS = { date: 0, merchant: 1, amount: 2, reference: null, status: null };
const csvRow = (merchant: string, cents: number, referenceNumber: string, date = '2026-02-01'): CsvRow => ({
	date: date as CsvRow['date'],
	merchant,
	cents,
	referenceNumber
});
const parsed = (
	rows: CsvRow[],
	extra: Partial<{ passedFilters: number; unreadableDates: number }> = {}
): Extract<ParsedCsv, { ok: true }> => ({
	ok: true,
	columns: COLUMNS,
	rows,
	passedFilters: rows.length,
	unreadableDates: 0,
	...extra
});
const hand = async (accountId: number, merchant: string, amount: number, date = '2026-01-29') =>
	(
		await db.execute(
			'INSERT INTO expenses (expense_account_id, merchant, amount, category, date, is_imported) VALUES (?, ?, ?, NULL, ?, 0)',
			[accountId, merchant, amount, date]
		)
	).lastInsertId;
const stored = (
	accountId: number,
	merchant: string,
	amount: number,
	category: string | null,
	date: string,
	ref: string | null
) =>
	db.execute(
		'INSERT INTO expenses (expense_account_id, merchant, amount, category, date, is_imported, reference_number) VALUES (?, ?, ?, ?, ?, ?, ?)',
		[accountId, merchant, amount, category, date, ref === null ? 0 : 1, ref]
	);
const all = () => db.select<ExpenseRow>('SELECT * FROM expenses ORDER BY id');

describe('buildReview', () => {
	it('matches a hand entry by amount and leaves the other row new', async () => {
		const id = await hand(acct, 'Coffee', 550);
		const review = await buildReview(
			db,
			acct,
			parsed([csvRow('Starbucks', 550, 'a'), csvRow('Amazon', 4299, 'b', '2026-02-02')])
		);
		expect(review.matches).toEqual([
			{
				expenseId: id,
				expenseMerchant: 'Coffee',
				expenseDate: '2026-01-29',
				row: { ...csvRow('Starbucks', 550, 'a'), category: null },
				newRowsBefore: 0
			}
		]);
		expect(review.newRows.map((r) => r.merchant)).toEqual(['Amazon']);
		expect(review.feedback).toBeNull();
	});

	it('one hand entry consumes one row; two entries match two rows', async () => {
		await hand(acct, 'Coffee', 550);
		const one = await buildReview(db, acct, parsed([csvRow('A', 550, 'a'), csvRow('B', 550, 'b')]));
		expect(one.matches).toHaveLength(1);
		expect(one.matches[0].row.merchant).toBe('A');
		expect(one.newRows.map((r) => r.merchant)).toEqual(['B']);

		await hand(acct, 'Tea', 550);
		const two = await buildReview(db, acct, parsed([csvRow('A', 550, 'a'), csvRow('B', 550, 'b')]));
		expect(two.matches).toHaveLength(2);
		expect(two.newRows).toEqual([]);
	});

	it('the pool is per account', async () => {
		const other = await addExpenseAccount(db, 'Savings');
		await hand(acct, 'Coffee', 550);
		const review = await buildReview(db, other, parsed([csvRow('Starbucks', 550, 'a')]));
		expect(review.matches).toEqual([]);
		expect(review.newRows).toHaveLength(1);
	});

	it('matches an entry up to 7 days either side, not 8', async () => {
		for (const [date, matched] of [
			['2026-02-02', 0],
			['2026-02-03', 1],
			['2026-02-17', 1],
			['2026-02-18', 0]
		] as const) {
			const id = await hand(acct, 'Coffee', 550, date);
			const review = await buildReview(db, acct, parsed([csvRow('Starbucks', 550, 'a', '2026-02-10')]));
			expect([date, review.matches.length, review.newRows.length]).toEqual([date, matched, 1 - matched]);
			await db.execute('DELETE FROM expenses WHERE id = ?', [id]);
		}
	});

	it('a row takes the entry closest in date', async () => {
		await hand(acct, 'Far', 550, '2026-01-27');
		const near = await hand(acct, 'Near', 550, '2026-02-02');
		const review = await buildReview(db, acct, parsed([csvRow('A', 550, 'a', '2026-02-01')]));
		expect(review.matches.map((m) => m.expenseId)).toEqual([near]);
	});

	it('an entry goes to the row closest in date, not the first one', async () => {
		await hand(acct, 'Coffee', 550, '2026-02-05');
		const review = await buildReview(
			db,
			acct,
			parsed([csvRow('Early', 550, 'a', '2026-02-01'), csvRow('Same day', 550, 'b', '2026-02-05')])
		);
		expect(review.matches.map((m) => m.row.merchant)).toEqual(['Same day']);
		expect(review.newRows.map((r) => r.merchant)).toEqual(['Early']);
	});

	it.each([
		['weekly, posted 4 days later', ['02-02', '02-09'], ['02-06', '02-13']],
		[
			'every weekday, posted 2 business days later',
			['02-02', '02-03', '02-04', '02-05', '02-06'],
			['02-04', '02-05', '02-06', '02-09', '02-10']
		],
		[
			'every day, posted a day later',
			['02-01', '02-02', '02-03', '02-04', '02-05', '02-06'],
			['02-02', '02-03', '02-04', '02-05', '02-06', '02-07']
		]
	])('pairs a run of same-amount purchases in order, leaving none over: %s', async (_name, entered, posted) => {
		const ids: number[] = [];
		for (const date of entered) ids.push(await hand(acct, 'Coffee', 550, `2026-${date}`));
		const rows = posted.map((date) => csvRow(date, 550, date, `2026-${date}`));

		const oldestFirst = await buildReview(db, acct, parsed(rows));
		expect(oldestFirst.matches.map((m) => [m.row.merchant, m.expenseId])).toEqual(posted.map((d, i) => [d, ids[i]]));
		expect(oldestFirst.newRows).toEqual([]);

		const newestFirst = await buildReview(db, acct, parsed(rows.toReversed()));
		expect(newestFirst.matches).toHaveLength(posted.length);
		expect(newestFirst.newRows).toEqual([]);
	});

	it('ties go to the earlier date, then the file order and the entry added first', async () => {
		const later = await hand(acct, 'Later', 550, '2026-02-03');
		const earlier = await hand(acct, 'Earlier', 550, '2026-01-30');
		const one = await buildReview(db, acct, parsed([csvRow('A', 550, 'a', '2026-02-01')]));
		expect(one.matches.map((m) => m.expenseId)).toEqual([earlier]);

		const sameDay = await hand(acct, 'Same day', 550, '2026-01-30');
		const two = await buildReview(
			db,
			acct,
			parsed([csvRow('A', 550, 'a', '2026-01-30'), csvRow('B', 550, 'b', '2026-01-30')])
		);
		expect(two.matches.map((m) => [m.row.merchant, m.expenseId])).toEqual([
			['A', earlier],
			['B', sameDay]
		]);
		expect(later).toBeLessThan(earlier);
	});

	it("an entry whose stored date isn't a real date never matches", async () => {
		await hand(acct, 'Coffee', 550, '2026-02-31');
		const review = await buildReview(db, acct, parsed([csvRow('Starbucks', 550, 'a', '2026-03-01')]));
		expect(review.matches).toEqual([]);
		expect(review.newRows).toHaveLength(1);
	});

	it('a match carries its row, with a guessed category and its place among the new rows', async () => {
		await stored(acct, 'Starbucks', 700, 'guilt_free', '2025-06-01', 'old');
		await hand(acct, 'Coffee', 550);
		const row = csvRow('Starbucks', 550, 'b');
		const review = await buildReview(db, acct, parsed([csvRow('A', 1, 'a'), row, csvRow('C', 2, 'c')]));
		expect(review.matches[0].row).toEqual({ ...row, category: 'guilt_free' });
		expect(review.matches[0].newRowsBefore).toBe(1);
	});

	it('ignores imported expenses when matching', async () => {
		await stored(acct, 'Coffee', 550, null, '2026-01-29', 'zzz');
		const review = await buildReview(db, acct, parsed([csvRow('Starbucks', 550, 'a')]));
		expect(review.matches).toEqual([]);
		expect(review.newRows).toHaveLength(1);
	});

	it('guesses categories from any account, skipping uncategorized', async () => {
		const other = await addExpenseAccount(db, 'Savings');
		await stored(other, 'Netflix', 1000, 'fixed_costs', '2026-01-01', null);
		await stored(acct, 'Netflix', 1000, null, '2026-02-01', null);
		const review = await buildReview(
			db,
			acct,
			parsed([csvRow('Netflix', 1599, 'a'), csvRow('Unknown Store', 100, 'b')])
		);
		expect(review.newRows.map((r) => r.category)).toEqual(['fixed_costs', null]);
	});

	it('skips references already stored in this account only', async () => {
		const other = await addExpenseAccount(db, 'Savings');
		await stored(acct, 'Old', 100, null, '2026-01-01', 'dup');
		await stored(other, 'Elsewhere', 200, null, '2026-01-01', 'other-acct');
		const review = await buildReview(
			db,
			acct,
			parsed([csvRow('A', 100, 'dup'), csvRow('B', 200, 'other-acct'), csvRow('C', 300, 'fresh')])
		);
		expect(review.newRows.map((r) => r.merchant)).toEqual(['B', 'C']);
	});

	it('compares references exactly, not loosely', async () => {
		await stored(acct, 'Old', 100, null, '2026-01-01', '123');
		const review = await buildReview(db, acct, parsed([csvRow('A', 100, '0123')]));
		expect(review.newRows).toHaveLength(1);
	});

	it('keeps two rows in one file with the same reference', async () => {
		const review = await buildReview(db, acct, parsed([csvRow('A', 100, 'same'), csvRow('B', 200, 'same')]));
		expect(review.newRows).toHaveLength(2);
	});

	it('re-importing the same file gives ALREADY_IMPORTED', async () => {
		const p = parsed([csvRow('A', 100, 'a'), csvRow('B', 200, 'b')]);
		const first = await buildReview(db, acct, p);
		await importReviewed(db, acct, first.newRows, first.matches);
		const again = await buildReview(db, acct, p);
		expect(again.newRows).toEqual([]);
		expect(again.matches).toEqual([]);
		expect(again.feedback).toBe(ALREADY_IMPORTED);
	});

	it('the date message wins over ALREADY_IMPORTED', async () => {
		await stored(acct, 'A', 100, null, '2026-01-01', 'a');
		const review = await buildReview(
			db,
			acct,
			parsed([csvRow('A', 100, 'a')], { passedFilters: 3, unreadableDates: 2 })
		);
		expect(review.feedback).toBe(unreadableDatesText(2));
	});

	it('a header-only file says no transactions were found', async () => {
		const review = await buildReview(db, acct, parsed([], { passedFilters: 0 }));
		expect(review).toEqual({ newRows: [], matches: [], feedback: NO_TRANSACTIONS });
	});

	it('a file whose rows were all filtered out says no transactions were found', async () => {
		// For example an all-Pending Citi file: nothing passes the status filter.
		const review = await buildReview(db, acct, parsed([], { passedFilters: 0, unreadableDates: 0 }));
		expect(review.feedback).toBe(NO_TRANSACTIONS);
		expect(review.feedback).not.toBe(ALREADY_IMPORTED);
	});

	it('never writes', async () => {
		await hand(acct, 'Coffee', 550);
		const before = await all();
		await buildReview(db, acct, parsed([csvRow('Starbucks', 550, 'a'), csvRow('B', 1, 'b')]));
		expect(await all()).toEqual(before);
	});
});

describe('importReviewed', () => {
	it('imports rows as imported with their reference', async () => {
		const rows: NewImportRow[] = [
			{ ...csvRow('Starbucks', 550, 'ref-1', '2026-02-01'), category: 'guilt_free' },
			{ ...csvRow('Target', 1500, 'ref-2', '2026-02-05'), category: null }
		];
		const result = await importReviewed(db, acct, rows, []);
		expect(result).toEqual({ imported: 2, matched: 0, skipped: 0 });
		expect(await all()).toMatchObject([
			{
				expense_account_id: acct,
				merchant: 'Starbucks',
				amount: 550,
				category: 'guilt_free',
				date: '2026-02-01',
				is_imported: 1,
				reference_number: 'ref-1'
			},
			{
				merchant: 'Target',
				amount: 1500,
				category: null,
				date: '2026-02-05',
				is_imported: 1,
				reference_number: 'ref-2'
			}
		]);
	});

	it('imports into the account it was given', async () => {
		const other = await addExpenseAccount(db, 'Savings');
		await importReviewed(db, other, [{ ...csvRow('A', 100, 'a'), category: null }], []);
		expect((await all())[0].expense_account_id).toBe(other);
	});

	it('updates approved matches and leaves the rest', async () => {
		const a = await hand(acct, 'Coffee', 550);
		const b = await hand(acct, 'Lunch', 1200);
		const review = await buildReview(db, acct, parsed([csvRow('Starbucks', 550, 'ra'), csvRow('Deli', 1200, 'rb')]));
		const result = await importReviewed(db, acct, [], [review.matches[0]]);
		expect(result).toEqual({ imported: 0, matched: 1, skipped: 0 });
		const rows = await all();
		expect(rows.find((r) => r.id === a)).toMatchObject({ is_imported: 1, reference_number: 'ra', merchant: 'Coffee' });
		expect(rows.find((r) => r.id === b)).toMatchObject({ is_imported: 0, reference_number: null });
		expect(rows).toHaveLength(2);
	});

	it('re-checks at import time', async () => {
		const m1 = await hand(acct, 'Coffee', 550);
		const m2 = await hand(acct, 'Lunch', 1200);
		const review = await buildReview(
			db,
			acct,
			parsed([
				csvRow('Starbucks', 550, 'ra'),
				csvRow('Deli', 1200, 'rb'),
				csvRow('New1', 100, 'n1'),
				csvRow('New2', 200, 'n2')
			])
		);
		expect(review.matches).toHaveLength(2);
		// Another Mac stores one new row's reference and imports one matched entry.
		await stored(acct, 'New1', 100, null, '2026-02-01', 'n1');
		await db.execute("UPDATE expenses SET is_imported = 1, reference_number = 'other' WHERE id = ?", [m2]);
		const result = await importReviewed(db, acct, review.newRows, review.matches);
		expect(result).toEqual({ imported: 1, matched: 1, skipped: 2 });
		const rows = await all();
		expect(rows.find((r) => r.id === m1)).toMatchObject({ is_imported: 1, reference_number: 'ra' });
		expect(rows.find((r) => r.id === m2)).toMatchObject({ reference_number: 'other' });
		expect(rows.filter((r) => r.reference_number === 'n1')).toHaveLength(1);
		expect(rows.filter((r) => r.merchant === 'New2')).toHaveLength(1);
	});

	it('skips a match whose reference was stored meanwhile', async () => {
		const id = await hand(acct, 'Coffee', 550);
		const review = await buildReview(db, acct, parsed([csvRow('Starbucks', 550, 'ra')]));
		expect(review.matches).toHaveLength(1);
		// Another Mac imported the same row as a new expense.
		await stored(acct, 'Starbucks', 550, null, '2026-02-01', 'ra');
		const result = await importReviewed(db, acct, [], review.matches);
		expect(result).toEqual({ imported: 0, matched: 0, skipped: 1 });
		expect((await all()).find((r) => r.id === id)).toMatchObject({ is_imported: 0, reference_number: null });
		expect((await all()).filter((r) => r.reference_number === 'ra')).toHaveLength(1);
	});

	it("skips a match whose entry's amount changed meanwhile", async () => {
		const id = await hand(acct, 'Coffee', 550);
		const review = await buildReview(db, acct, parsed([csvRow('Starbucks', 550, 'ra')]));
		await db.execute('UPDATE expenses SET amount = 600 WHERE id = ?', [id]);
		const result = await importReviewed(db, acct, [], review.matches);
		expect(result).toEqual({ imported: 0, matched: 0, skipped: 1 });
		expect((await all()).find((r) => r.id === id)).toMatchObject({ is_imported: 0, reference_number: null, amount: 600 });
	});

	it('a match whose expense was deleted is skipped', async () => {
		const id = await hand(acct, 'Coffee', 550);
		const review = await buildReview(db, acct, parsed([csvRow('Starbucks', 550, 'ra')]));
		await db.execute('DELETE FROM expenses WHERE id = ?', [id]);
		const result = await importReviewed(db, acct, [], review.matches);
		expect(result).toEqual({ imported: 0, matched: 0, skipped: 1 });
		expect(await all()).toEqual([]);
	});

	it('refuses a deleted account', async () => {
		const gone = await addExpenseAccount(db, 'Gone');
		await db.execute('DELETE FROM expense_accounts WHERE id = ?', [gone]);
		await hand(acct, 'Coffee', 550);
		const match: ImportMatch = {
			expenseId: 1,
			expenseMerchant: 'x',
			expenseDate: '2026-01-01',
			row: { ...csvRow('y', 550, 'm', '2026-01-02'), category: null },
			newRowsBefore: 0
		};
		const err = await importReviewed(db, gone, [{ ...csvRow('A', 100, 'a'), category: null }], [match]).catch(
			(e: unknown) => e
		);
		expect(err).toBeInstanceOf(ExpenseRuleError);
		expect((err as Error).message).toBe(ACCOUNT_GONE);
		expect(await all()).toHaveLength(1);
	});

	it('the driver rejects a NaN amount', async () => {
		await expect(
			db.execute('INSERT INTO expenses (expense_account_id, merchant, amount, date) VALUES (?, ?, ?, ?)', [
				acct,
				'x',
				NaN,
				'2026-01-01'
			])
		).rejects.toThrow(/NOT NULL/);
	});

	it('writes nothing when one statement fails', async () => {
		const rows: NewImportRow[] = [
			{ ...csvRow('Good', 100, 'g'), category: null },
			{ ...csvRow('Bad', NaN, 'b'), category: null }
		];
		await expect(importReviewed(db, acct, rows, [])).rejects.toThrow();
		expect(await all()).toEqual([]);
	});
});
