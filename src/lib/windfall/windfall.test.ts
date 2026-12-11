import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import { checkWindfallDraft, getWindfallSplit, saveWindfallSplit, windfallTotal } from './windfall';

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

describe('checkWindfallDraft', () => {
	const draft = (savings: string, investments: string, guiltFree: string, debt: string) => ({ savings, investments, guiltFree, debt });

	it('accepts whole numbers that add up to 100', () => {
		expect(checkWindfallDraft(draft('25', '55', '10', '10'))).toEqual({
			ok: true,
			split: { savings: 25, investments: 55, guiltFree: 10, debt: 10 }
		});
	});
	it('shows the total when whole numbers miss 100', () => {
		expect(checkWindfallDraft(draft('30', '50', '10', '9'))).toEqual({ ok: false, message: 'Total: 99% — must equal 100%' });
	});
	it('asks for every split when a field is blank, even if the rest add up to 100', () => {
		expect(checkWindfallDraft(draft('', '80', '10', '10'))).toEqual({ ok: false, message: 'Fill in every split.' });
		expect(checkWindfallDraft(draft('30', '50', '  ', '20'))).toEqual({ ok: false, message: 'Fill in every split.' });
	});
	it('asks for whole numbers when a split has a fraction, even if they add up to 100', () => {
		expect(checkWindfallDraft(draft('30.5', '49.5', '10', '10'))).toEqual({ ok: false, message: 'Use whole numbers from 0 to 100.' });
	});
	it('asks for whole numbers from 0 to 100 when a split is out of range', () => {
		expect(checkWindfallDraft(draft('101', '-1', '0', '0'))).toEqual({ ok: false, message: 'Use whole numbers from 0 to 100.' });
	});
	it('asks for whole numbers when a split is not a number', () => {
		expect(checkWindfallDraft(draft('abc', '50', '25', '25'))).toEqual({ ok: false, message: 'Use whole numbers from 0 to 100.' });
	});
});
