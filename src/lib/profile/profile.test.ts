import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import { getProfile, saveEmergencyFundMonths, saveRetirementSettings } from './profile';

let db: NodeDbDriver;
let dispose: () => Promise<void>;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
});
afterEach(async () => {
	await dispose();
});

const DEFAULTS = {
	dateOfBirth: null,
	retirementAge: 65,
	expectedReturn: 7,
	withdrawalRate: 4,
	emergencyFundMonths: 6
};

describe('profile', () => {
	it("a new file's profile has the defaults (65, 7, 4, 6, no birthday)", async () => {
		expect(await getProfile(db)).toEqual(DEFAULTS);
	});

	it('saves retirement settings with rates at one decimal (7.25 is stored as 7.3)', async () => {
		await saveRetirementSettings(db, {
			dateOfBirth: '1998-06-15',
			retirementAge: 60,
			expectedReturn: 7.25,
			withdrawalRate: 3.5
		});
		expect(await getProfile(db)).toMatchObject({
			dateOfBirth: '1998-06-15',
			retirementAge: 60,
			expectedReturn: 7.3,
			withdrawalRate: 3.5
		});
		await saveRetirementSettings(db, {
			dateOfBirth: null,
			retirementAge: null,
			expectedReturn: null,
			withdrawalRate: null
		});
		expect(await getProfile(db)).toEqual({
			dateOfBirth: null,
			retirementAge: null,
			expectedReturn: null,
			withdrawalRate: null,
			emergencyFundMonths: 6
		});
	});

	it('saves the emergency fund goal', async () => {
		await saveEmergencyFundMonths(db, 9);
		expect((await getProfile(db)).emergencyFundMonths).toBe(9);
	});

	it('a stored birthday that is not a real date loads as no birthday', async () => {
		for (const bad of ['1990-02-30', '1990-13-01', 'soon']) {
			await db.execute('UPDATE profile SET date_of_birth = ?', [bad]);
			expect((await getProfile(db)).dateOfBirth).toBeNull();
		}
	});

	it('creates the row when the file has none', async () => {
		await db.execute('DELETE FROM profile');
		expect(await getProfile(db)).toEqual(DEFAULTS);
		await saveEmergencyFundMonths(db, 12);
		expect(await getProfile(db)).toEqual({ ...DEFAULTS, emergencyFundMonths: 12 });
		await db.execute('DELETE FROM profile');
		await saveRetirementSettings(db, {
			dateOfBirth: '1990-01-02',
			retirementAge: 62,
			expectedReturn: 5,
			withdrawalRate: 3
		});
		expect(await getProfile(db)).toEqual({
			dateOfBirth: '1990-01-02',
			retirementAge: 62,
			expectedReturn: 5,
			withdrawalRate: 3,
			emergencyFundMonths: 6
		});
		expect(await db.select('SELECT id FROM profile')).toHaveLength(1);
	});
});
