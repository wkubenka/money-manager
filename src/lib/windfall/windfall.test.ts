import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import { getWindfallSplit, saveWindfallSplit, windfallTotal } from './windfall';

let db: NodeDbDriver;
let dispose: () => Promise<void>;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
});
afterEach(async () => {
	await dispose();
});

describe('windfall split', () => {
	it('starts at 30 / 50 / 10 / 10', async () => {
		expect(await getWindfallSplit(db)).toEqual({ savings: 30, investments: 50, guiltFree: 10, debt: 10 });
	});
	it('saves a split that adds up to 100', async () => {
		await saveWindfallSplit(db, { savings: 25, investments: 25, guiltFree: 25, debt: 25 });
		expect(await getWindfallSplit(db)).toEqual({ savings: 25, investments: 25, guiltFree: 25, debt: 25 });
	});
	it.each([
		[{ savings: 30, investments: 50, guiltFree: 10, debt: 9 }],
		[{ savings: 30, investments: 50, guiltFree: 10, debt: 11 }],
		[{ savings: -10, investments: 90, guiltFree: 10, debt: 10 }],
		[{ savings: 30.5, investments: 49.5, guiltFree: 10, debt: 10 }]
	])('refuses %o and keeps the saved split', async (s) => {
		await expect(saveWindfallSplit(db, s)).rejects.toThrow('Splits must add up to 100%.');
		expect(await getWindfallSplit(db)).toEqual({ savings: 30, investments: 50, guiltFree: 10, debt: 10 });
	});
	it('sums the four values', () => {
		expect(windfallTotal({ savings: 1, investments: 2, guiltFree: 3, debt: 4 })).toBe(10);
	});
});
