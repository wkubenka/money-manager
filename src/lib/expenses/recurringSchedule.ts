// When a monthly expense is due. Pure functions: `today` is an argument, never the clock.

import { isYmd, monthBounds, type Ymd } from '../format/dates';

/** `YYYY-MM`. Compares in date order as text. */
export type Ym = string;

const monthOf = (date: Ymd): Ym => date.slice(0, 7);

/** The day in that month, or the month's last day if it's shorter. */
export function dueDate(month: Ym, day: number): Ymd {
	const date = `${month}-${String(day).padStart(2, '0')}`;
	const { last } = monthBounds(`${month}-01`);
	return date < last ? date : last;
}

export function nextMonth(month: Ym): Ym {
	const [y, m] = month.split('-').map(Number);
	return m === 12 ? `${String(y + 1).padStart(4, '0')}-01` : `${month.slice(0, 5)}${String(m + 1).padStart(2, '0')}`;
}

/**
 * The first month to add for an item that's new or whose day just changed: the next time the day comes, today
 * included, but always after a month already added. So saving an item never adds an expense dated before today.
 */
export function firstDueMonth(day: number, today: Ymd, lastAdded: Ym | null): Ym {
	const thisMonth = monthOf(today);
	const next = dueDate(thisMonth, day) >= today ? thisMonth : nextMonth(thisMonth);
	return lastAdded !== null && lastAdded >= next ? nextMonth(lastAdded) : next;
}

/**
 * Every month from `nextDue` on whose day has come by `today`, oldest first. None if `nextDue` isn't a real month:
 * another program may have written the file, and stepping on from a bad month might never end.
 */
export function dueMonths(nextDue: Ym, day: number, today: Ymd): Ym[] {
	const months: Ym[] = [];
	if (!isYmd(`${nextDue}-01`)) return months;
	for (let month = nextDue; dueDate(month, day) <= today; month = nextMonth(month)) months.push(month);
	return months;
}
