import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import {
	addAccount,
	AccountRuleError,
	listAccounts,
	removeAccount,
	updateAccount,
	type Account,
	type NewAccount
} from './accounts';

let db: NodeDbDriver;
let dispose: () => Promise<void>;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
});
afterEach(async () => {
	await dispose();
});

const GONE = "This account isn't in this file any more.";
const EF_REMOVE = "The emergency fund can't be removed.";

const fresh = (over: Partial<NewAccount> = {}): NewAccount => ({
	category: 'assets',
	name: 'Car',
	balance: 1500000,
	minimumPayment: null,
	interestRate: null,
	...over
});

async function find(id: number): Promise<Account | undefined> {
	return (await listAccounts(db)).find((a) => a.id === id);
}

async function emergencyFund(): Promise<Account> {
	return (await listAccounts(db)).find((a) => a.isEmergencyFund)!;
}

describe('net worth account data access', () => {
	it('adds an account with its balance in cents and sort order 0', async () => {
		const id = await addAccount(db, fresh());
		expect(await find(id)).toEqual({
			id,
			category: 'assets',
			name: 'Car',
			balance: 1500000,
			sortOrder: 0,
			isEmergencyFund: false,
			minimumPayment: null,
			interestRate: null
		});
	});

	it('stores debt fields only for debt accounts', async () => {
		const a = await addAccount(db, fresh({ minimumPayment: 100, interestRate: 5 }));
		expect(await find(a)).toMatchObject({ minimumPayment: null, interestRate: null });
		const d = await addAccount(
			db,
			fresh({ category: 'debt', name: 'Card', minimumPayment: 2500, interestRate: 24.99 })
		);
		expect(await find(d)).toMatchObject({ minimumPayment: 2500, interestRate: 24.99 });
	});

	it('debt fields are optional', async () => {
		const d = await addAccount(db, fresh({ category: 'debt', name: 'Loan' }));
		expect(await find(d)).toMatchObject({ minimumPayment: null, interestRate: null });
	});

	it('edits name and balance', async () => {
		const id = await addAccount(db, fresh());
		await updateAccount(db, id, { name: 'Truck', balance: 99 });
		expect(await find(id)).toMatchObject({ name: 'Truck', balance: 99 });
	});

	it("edits a debt account's minimum payment and interest rate", async () => {
		const id = await addAccount(db, fresh({ category: 'debt', name: 'Card' }));
		await updateAccount(db, id, { balance: 10, minimumPayment: 3000, interestRate: 19.5 });
		expect(await find(id)).toMatchObject({ name: 'Card', minimumPayment: 3000, interestRate: 19.5 });
		await updateAccount(db, id, { balance: 10 });
		expect(await find(id)).toMatchObject({ minimumPayment: 3000, interestRate: 19.5 });
		await updateAccount(db, id, { balance: 10, minimumPayment: null, interestRate: null });
		expect(await find(id)).toMatchObject({ minimumPayment: null, interestRate: null });
	});

	it('does not write debt fields on a non-debt account', async () => {
		const id = await addAccount(db, fresh());
		await updateAccount(db, id, { balance: 1, minimumPayment: 100, interestRate: 5 });
		expect(await find(id)).toMatchObject({ minimumPayment: null, interestRate: null });
	});

	it('the emergency fund keeps its name when edited', async () => {
		const ef = await emergencyFund();
		await updateAccount(db, ef.id, { name: 'Renamed', balance: 500000 });
		expect(await find(ef.id)).toMatchObject({ name: 'Emergency Fund', balance: 500000 });
	});

	it("the emergency fund can't be removed", async () => {
		const ef = await emergencyFund();
		await expect(removeAccount(db, ef.id)).rejects.toThrow(EF_REMOVE);
		await expect(removeAccount(db, ef.id)).rejects.toBeInstanceOf(AccountRuleError);
		expect(await find(ef.id)).toBeDefined();
	});

	it('removes an account', async () => {
		const id = await addAccount(db, fresh());
		await removeAccount(db, id);
		expect(await find(id)).toBeUndefined();
	});

	it('lists accounts by sort order, then name in binary order, then id', async () => {
		await db.execute('DELETE FROM net_worth_accounts');
		const ins = (name: string, sort: number) =>
			db.execute(
				"INSERT INTO net_worth_accounts (category, name, balance, sort_order) VALUES ('assets', ?, 0, ?)",
				[name, sort]
			);
		await ins('apple', 0);
		await ins('Zebra', 0);
		await ins('Late', 2);
		await ins('Same', 1);
		await ins('Same', 1);
		const list = await listAccounts(db);
		expect(list.map((a) => a.name)).toEqual(['Zebra', 'apple', 'Same', 'Same', 'Late']);
		expect(list[2].id).toBeLessThan(list[3].id);
	});

	it('refuses writes to an account that no longer exists', async () => {
		const id = await addAccount(db, fresh());
		await removeAccount(db, id);
		await expect(updateAccount(db, id, { name: 'x', balance: 1 })).rejects.toThrow(GONE);
		await expect(removeAccount(db, id)).rejects.toThrow(GONE);
		await expect(removeAccount(db, id)).rejects.toBeInstanceOf(AccountRuleError);
	});

	it('keeps the emergency fund flag on any category', async () => {
		await db.execute(
			"INSERT INTO net_worth_accounts (category, name, balance, is_emergency_fund) VALUES ('debt', 'Odd', -500, 1)"
		);
		const odd = (await listAccounts(db)).find((a) => a.name === 'Odd')!;
		expect(odd).toMatchObject({ category: 'debt', balance: -500, isEmergencyFund: true });
		await expect(removeAccount(db, odd.id)).rejects.toThrow(EF_REMOVE);
		await updateAccount(db, odd.id, { name: 'Changed', balance: -100 });
		expect(await find(odd.id)).toMatchObject({ name: 'Odd', balance: -100 });
	});
});

describe('interest rate precision', () => {
	it('loads a stored three-decimal rate rounded to two, like the decimal:2 cast', async () => {
		const id = await addAccount(db, fresh({ category: 'debt', name: 'Card', minimumPayment: 2500, interestRate: 5 }));
		await db.execute('UPDATE net_worth_accounts SET interest_rate = 5.555 WHERE id = ?', [id]);
		expect((await find(id))?.interestRate).toBe(5.56);
	});
});
