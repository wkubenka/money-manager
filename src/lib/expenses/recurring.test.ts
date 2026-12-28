import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import { buildReview } from './csv/importReview';
import { addExpenseAccount, removeExpenseAccount } from './expenseAccounts';
import { ACCOUNT_GONE, removeExpense, type ExpenseRow } from './expenses';
import {
	RECURRING_GONE,
	addDue,
	addRecurring,
	listRecurring,
	removeRecurring,
	updateRecurring,
	type RecurringDetails
} from './recurring';

const TODAY = '2026-12-27';
const RENT: RecurringDetails = { merchant: 'Rent', category: 'fixed_costs', amount: 220000, day: 1 };

let db: NodeDbDriver;
let dispose: () => Promise<void>;
let acct: number;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
	acct = await addExpenseAccount(db, 'Checking');
});
afterEach(async () => {
	vi.restoreAllMocks();
	await dispose();
});

const expenses = () => db.select<ExpenseRow>('SELECT * FROM expenses ORDER BY id');
const dates = async () => (await expenses()).map((e) => e.date);

describe('listRecurring', () => {
	it("lists the account's items by day, then merchant", async () => {
		const other = await addExpenseAccount(db, 'Card');
		await addRecurring(db, acct, { ...RENT, merchant: 'Water', day: 28 }, TODAY);
		await addRecurring(db, acct, { ...RENT, merchant: 'Gym', day: 28 }, TODAY);
		const id = await addRecurring(db, acct, RENT, TODAY);
		await addRecurring(db, other, { ...RENT, merchant: 'Elsewhere' }, TODAY);

		const items = await listRecurring(db, acct);
		expect(items.map((i) => i.merchant)).toEqual(['Rent', 'Gym', 'Water']);
		expect(items[0]).toEqual({ id, accountId: acct, ...RENT });
	});
});

describe('addDue', () => {
	it('adds each missed month with its own date', async () => {
		await addRecurring(db, acct, RENT, TODAY);
		expect(await expenses()).toEqual([]);

		expect(await addDue(db, '2027-03-01')).toBe(3);
		expect(await dates()).toEqual(['2027-01-01', '2027-02-01', '2027-03-01']);
		expect((await expenses())[0]).toMatchObject({
			expense_account_id: acct,
			merchant: 'Rent',
			amount: 220000,
			category: 'fixed_costs',
			is_imported: 0,
			reference_number: null
		});
	});

	it('uses the last day of a shorter month', async () => {
		await addRecurring(db, acct, { ...RENT, day: 31 }, '2027-01-15');
		await addDue(db, '2027-03-30');
		expect(await dates()).toEqual(['2027-01-31', '2027-02-28']);
	});

	it('a second run adds nothing', async () => {
		await addRecurring(db, acct, RENT, TODAY);
		await addDue(db, '2027-01-01');
		expect(await addDue(db, '2027-01-01')).toBe(0);
		expect(await dates()).toEqual(['2027-01-01']);
	});

	it('two runs at once add one expense', async () => {
		await addRecurring(db, acct, RENT, TODAY);
		const added = await Promise.all([addDue(db, '2027-01-01'), addDue(db, '2027-01-01')]);
		expect(added).toEqual([1, 0]);
		expect(await dates()).toEqual(['2027-01-01']);
	});

	it('a deleted expense stays deleted', async () => {
		await addRecurring(db, acct, { ...RENT, day: 27 }, TODAY);
		await removeExpense(db, (await expenses())[0].id);
		expect(await addDue(db, TODAY)).toBe(0);
		expect(await expenses()).toEqual([]);
	});

	it('nothing due writes nothing', async () => {
		await addRecurring(db, acct, RENT, TODAY);
		const transaction = vi.spyOn(db, 'transaction');
		const execute = vi.spyOn(db, 'execute');
		expect(await addDue(db, '2026-12-31')).toBe(0);
		expect(transaction).not.toHaveBeenCalled();
		expect(execute).not.toHaveBeenCalled();
	});

	it('an Ignored item is added as Ignored', async () => {
		await addRecurring(db, acct, { ...RENT, category: 'ignored', day: 27 }, TODAY);
		expect((await expenses())[0].category).toBe('ignored');
	});

	it("an item without an account doesn't block the others", async () => {
		await addRecurring(db, acct, RENT, TODAY);
		await db.execute('PRAGMA foreign_keys = OFF');
		await db.execute(
			`INSERT INTO recurring_expenses (expense_account_id, merchant, amount, category, day_of_month, next_due_month)
			VALUES (999, 'Lost', 100, 'savings', 1, '2026-12')`
		);
		await db.execute('PRAGMA foreign_keys = ON');
		expect(await addDue(db, '2027-01-01')).toBe(1);
		expect((await expenses()).map((e) => e.merchant)).toEqual(['Rent']);
	});

	it('a later CSV import matches an added expense', async () => {
		await addRecurring(db, acct, { ...RENT, day: 27 }, TODAY);
		const review = await buildReview(db, acct, {
			ok: true,
			columns: {} as never,
			rows: [{ date: '2026-12-29', merchant: 'LANDLORD LLC', cents: 220000, referenceNumber: 'ref' }],
			passedFilters: 1,
			unreadableDates: 0
		});
		expect(review.matches).toHaveLength(1);
		expect(review.newRows).toEqual([]);
	});
});

describe('addRecurring', () => {
	it("adds an item due today when it's saved", async () => {
		await addRecurring(db, acct, { ...RENT, day: 27 }, TODAY);
		expect(await dates()).toEqual([TODAY]);
	});

	it('saves nothing if its first expense fails, so trying again makes one item', async () => {
		const today = { ...RENT, day: 27 };
		const transaction = db.transaction.bind(db);
		vi.spyOn(db, 'transaction').mockImplementationOnce((statements) =>
			transaction([...statements, { sql: 'INSERT INTO no_such_table VALUES (1)' }])
		);
		await expect(addRecurring(db, acct, today, TODAY)).rejects.toThrow('no_such_table');
		await addRecurring(db, acct, today, TODAY);
		expect(await listRecurring(db, acct)).toHaveLength(1);
		expect(await dates()).toEqual([TODAY]);
		expect(await addDue(db, TODAY)).toBe(0);
	});

	it('is refused for a missing account', async () => {
		await expect(addRecurring(db, 999, RENT, TODAY)).rejects.toThrow(ACCOUNT_GONE);
		await expect(addRecurring(db, 999, { ...RENT, day: 27 }, TODAY)).rejects.toThrow(ACCOUNT_GONE);
		expect(await expenses()).toEqual([]);
	});
});

describe('updateRecurring', () => {
	it('an amount change leaves past expenses and the schedule alone', async () => {
		const id = await addRecurring(db, acct, { ...RENT, day: 27 }, TODAY);
		await updateRecurring(db, id, { ...RENT, day: 27, amount: 230000 }, TODAY);
		await addDue(db, '2027-01-27');
		expect((await expenses()).map((e) => [e.date, e.amount])).toEqual([
			['2026-12-27', 220000],
			['2027-01-27', 230000]
		]);
	});

	it.each([
		{ from: 31, to: 5, added: false, next: '2027-01-05' },
		{ from: 5, to: 30, added: false, next: '2026-12-30' },
		{ from: 1, to: 30, added: true, next: '2027-01-30' }
	])('changing day $from to $to on December 27 (added: $added) is next added on $next', async (c) => {
		const id = await addRecurring(db, acct, { ...RENT, day: c.from }, c.added ? '2026-12-01' : TODAY);
		const before = await dates();
		expect(before).toEqual(c.added ? ['2026-12-01'] : []);

		await updateRecurring(db, id, { ...RENT, day: c.to }, TODAY);
		expect(await dates()).toEqual(before);
		await addDue(db, '2027-01-31');
		expect((await dates())[before.length]).toBe(c.next);
	});

	it('moving the day to today adds it at once', async () => {
		const id = await addRecurring(db, acct, { ...RENT, day: 30 }, TODAY);
		await updateRecurring(db, id, { ...RENT, day: 27 }, TODAY);
		expect(await dates()).toEqual([TODAY]);
	});

	it('what was due is added with the old details before an edit', async () => {
		const id = await addRecurring(db, acct, { ...RENT, day: 15 }, '2026-12-10');
		await updateRecurring(db, id, { ...RENT, day: 25, amount: 1 }, '2026-12-20');
		expect((await expenses()).map((e) => [e.date, e.amount])).toEqual([['2026-12-15', 220000]]);
	});

	it('editing a removed item is refused', async () => {
		const id = await addRecurring(db, acct, RENT, TODAY);
		await removeRecurring(db, id);
		await expect(updateRecurring(db, id, { ...RENT, day: 27 }, TODAY)).rejects.toThrow(RECURRING_GONE);
		expect(await expenses()).toEqual([]);
	});
});

describe('removing', () => {
	it('an item keeps the expenses already added', async () => {
		const id = await addRecurring(db, acct, { ...RENT, day: 27 }, TODAY);
		await removeRecurring(db, id);
		expect(await listRecurring(db, acct)).toEqual([]);
		expect(await addDue(db, '2027-06-30')).toBe(0);
		expect(await dates()).toEqual([TODAY]);
	});

	it('the account removes its items too', async () => {
		await addRecurring(db, acct, { ...RENT, day: 27 }, TODAY);
		await removeExpenseAccount(db, acct);
		expect(await db.select('SELECT id FROM recurring_expenses')).toEqual([]);
		expect(await expenses()).toEqual([]);
	});
});
