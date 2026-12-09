import type { Db } from '../db/types';

export interface WindfallSplit {
	savings: number;
	investments: number;
	guiltFree: number;
	debt: number;
}

export const WINDFALL_BUCKETS: { key: keyof WindfallSplit; label: string; color: string }[] = [
	{ key: 'savings', label: 'Savings', color: '#c8a96e' },
	{ key: 'investments', label: 'Investments', color: '#4ebb78' },
	{ key: 'guiltFree', label: 'Guilt-Free', color: '#c084fc' },
	{ key: 'debt', label: 'Debt', color: '#6da6d8' }
];

export class WindfallError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'WindfallError';
	}
}

export function windfallTotal(s: WindfallSplit): number {
	return s.savings + s.investments + s.guiltFree + s.debt;
}

interface WindfallRow {
	savings_percent: number;
	investments_percent: number;
	guilt_free_percent: number;
	debt_percent: number;
}

export async function getWindfallSplit(db: Db): Promise<WindfallSplit> {
	const [row] = await db.select<WindfallRow>(
		'SELECT savings_percent, investments_percent, guilt_free_percent, debt_percent FROM windfall_plan ORDER BY id LIMIT 1'
	);
	return {
		savings: row.savings_percent,
		investments: row.investments_percent,
		guiltFree: row.guilt_free_percent,
		debt: row.debt_percent
	};
}

export async function saveWindfallSplit(db: Db, s: WindfallSplit): Promise<void> {
	const values = [s.savings, s.investments, s.guiltFree, s.debt];
	if (!values.every((v) => Number.isInteger(v) && v >= 0 && v <= 100) || windfallTotal(s) !== 100) {
		throw new WindfallError('Splits must add up to 100%.');
	}
	await db.execute(
		`UPDATE windfall_plan SET savings_percent = ?, investments_percent = ?, guilt_free_percent = ?,
			debt_percent = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = (SELECT id FROM windfall_plan ORDER BY id LIMIT 1)`,
		values
	);
}
