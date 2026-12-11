// Calendar helpers on `YYYY-MM-DD` strings. Pure functions take `today` as an argument and
// never read the clock; only `localToday` does. Month names are fixed English, not Intl.

export type Ymd = string;

const MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December',
];

const pad = (n: number, width: number) => String(n).padStart(width, '0');
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysIn = (y: number, m: number) =>
	m === 2 ? (isLeap(y) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31;
const format = (y: number, m: number, d: number): Ymd => `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;

function parts(date: Ymd): { y: number; m: number; d: number } {
	const [y, m, d] = date.split('-').map(Number);
	return { y, m, d };
}

/** Today's date from the local fields of `now`. */
export function localToday(now: Date = new Date()): Ymd {
	return format(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** True for a real calendar date in exactly `YYYY-MM-DD` form. */
export function isYmd(text: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
	const { y, m, d } = parts(text);
	return m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
}

/**
 * A date as typed: `M/D/YYYY` with `/`, `-` or `.` between the parts, eight digits `MMDDYYYY`, or `YYYY-MM-DD`.
 * Null unless it names a real calendar date with a four-digit year.
 */
export function parseTypedDate(text: string): Ymd | null {
	const t = text.trim();
	if (isYmd(t)) return t;
	const m = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/.exec(t) ?? /^(\d{2})()(\d{2})(\d{4})$/.exec(t);
	if (!m) return null;
	const ymd = format(Number(m[4]), Number(m[1]), Number(m[3]));
	return isYmd(ymd) ? ymd : null;
}

/** A stored date as the Birthday field shows it: `MM/DD/YYYY`. */
export function typedDate(date: Ymd): string {
	const { y, m, d } = parts(date);
	return `${pad(m, 2)}/${pad(d, 2)}/${pad(y, 4)}`;
}

/**
 * Whole years, like Carbon's `age`; a birthday today counts as had. For a birthday after `today` it is the negated
 * whole years until then (truncating toward zero), so a birthday within a year gives 0.
 */
export function ageOn(dateOfBirth: Ymd, today: Ymd): number {
	if (dateOfBirth > today) return -ageOn(today, dateOfBirth) || 0;
	const b = parts(dateOfBirth);
	const t = parts(today);
	const hadBirthday = t.m > b.m || (t.m === b.m && t.d >= b.d);
	return t.y - b.y - (hadBirthday ? 0 : 1);
}

export function monthBounds(today: Ymd): { first: Ymd; last: Ymd } {
	const { y, m } = parts(today);
	return { first: format(y, m, 1), last: format(y, m, daysIn(y, m)) };
}

export function monthName(today: Ymd): string {
	return MONTHS[parts(today).m - 1];
}

/** e.g. `Dec 3`. */
export function monthDayLabel(date: Ymd): string {
	const { m, d } = parts(date);
	return `${MONTHS[m - 1].slice(0, 3)} ${d}`;
}

/** Carbon `addMonthsNoOverflow` then `format('M Y')`, e.g. `Mar 2029`. */
export function monthYearAfter(today: Ymd, months: number): string {
	const { y, m } = parts(today);
	const index = y * 12 + (m - 1) + months;
	const year = Math.floor(index / 12);
	return `${MONTHS[index - year * 12].slice(0, 3)} ${year}`;
}
