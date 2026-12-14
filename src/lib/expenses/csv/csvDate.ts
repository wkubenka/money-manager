import { isYmd, type Ymd } from '$lib/format/dates';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const US = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

/** Reads `YYYY-MM-DD` or `M/D/YYYY` as a real calendar date; anything else is null. */
export function readCsvDate(s: string): Ymd | null {
	if (ISO.test(s)) return isYmd(s) ? s : null;
	const match = US.exec(s);
	if (!match) return null;
	const ymd = `${match[3]}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`;
	return isYmd(ymd) ? ymd : null;
}
