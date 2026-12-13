import type { Db } from '../db/types';
import { isYmd, type Ymd } from '../format/dates';
import { toScale } from '../format/phpMath';

export interface Profile {
	dateOfBirth: Ymd | null;
	retirementAge: number | null;
	expectedReturn: number | null;
	withdrawalRate: number | null;
	emergencyFundMonths: number;
}

export interface RetirementSettings {
	dateOfBirth: Ymd | null;
	retirementAge: number | null;
	expectedReturn: number | null;
	withdrawalRate: number | null;
}

interface ProfileRow {
	date_of_birth: string | null;
	retirement_age: number | null;
	expected_return: number | null;
	withdrawal_rate: number | null;
	emergency_fund_months: number;
}

const DEFAULTS: Profile = {
	dateOfBirth: null,
	retirementAge: 65,
	expectedReturn: 7,
	withdrawalRate: 4,
	emergencyFundMonths: 6
};

/** The lowest-id row, or the defaults when the file has none (the old `Profile::instance()`). */
export async function getProfile(db: Db): Promise<Profile> {
	const rows = await db.select<ProfileRow>(
		`SELECT date_of_birth, retirement_age, expected_return, withdrawal_rate, emergency_fund_months
		FROM profile ORDER BY id LIMIT 1`
	);
	const row = rows[0];
	if (!row) return { ...DEFAULTS };
	return {
		// A file written by hand or by another program can hold a birthday that isn't a real date.
		dateOfBirth: row.date_of_birth !== null && isYmd(row.date_of_birth) ? row.date_of_birth : null,
		retirementAge: row.retirement_age,
		expectedReturn: row.expected_return,
		withdrawalRate: row.withdrawal_rate,
		emergencyFundMonths: row.emergency_fund_months
	};
}

const rate = (x: number | null): number | null => (x === null ? null : Number(toScale(x, 1)));

export async function saveRetirementSettings(db: Db, s: RetirementSettings): Promise<void> {
	const expectedReturn = rate(s.expectedReturn);
	const withdrawalRate = rate(s.withdrawalRate);
	const updated = await db.execute(
		`UPDATE profile SET date_of_birth = ?, retirement_age = ?, expected_return = ?, withdrawal_rate = ?,
			updated_at = CURRENT_TIMESTAMP
		WHERE id = (SELECT MIN(id) FROM profile)`,
		[s.dateOfBirth, s.retirementAge, expectedReturn, withdrawalRate]
	);
	if (updated.rowsAffected > 0) return;
	await db.execute(
		`INSERT INTO profile (date_of_birth, retirement_age, expected_return, withdrawal_rate)
		VALUES (?, ?, ?, ?)`,
		[s.dateOfBirth, s.retirementAge, expectedReturn, withdrawalRate]
	);
}

export async function saveEmergencyFundMonths(db: Db, months: number): Promise<void> {
	const updated = await db.execute(
		`UPDATE profile SET emergency_fund_months = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = (SELECT MIN(id) FROM profile)`,
		[months]
	);
	if (updated.rowsAffected > 0) return;
	await db.execute('INSERT INTO profile (emergency_fund_months) VALUES (?)', [months]);
}
