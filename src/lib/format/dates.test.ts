import { describe, expect, it } from 'vitest';
import {
	daysBetween,
	ageOn,
	expenseDateLabel,
	isYmd,
	localToday,
	monthBounds,
	monthDayLabel,
	monthName,
	monthYearAfter,
	monthYearLabel,
} from './dates';

describe('dates', () => {
	it.each([
		['1990-06-15', '2026-06-14', 35],
		['1990-06-15', '2026-06-15', 36],
		['2000-02-29', '2023-02-28', 22],
		['2000-02-29', '2023-03-01', 23],
		['2027-01-01', '2026-12-11', 0],
		['2026-12-12', '2026-12-11', 0],
		['2030-01-01', '2026-12-11', -3],
		['2028-12-11', '2026-12-11', -2],
	])('ageOn(%s, %s) is %i', (dob, today, age) => expect(ageOn(dob, today)).toBe(age));
	it('monthBounds', () => {
		expect(monthBounds('2026-02-14')).toEqual({ first: '2026-02-01', last: '2026-02-28' });
		expect(monthBounds('2028-02-01')).toEqual({ first: '2028-02-01', last: '2028-02-29' });
		expect(monthBounds('2026-12-31')).toEqual({ first: '2026-12-01', last: '2026-12-31' });
	});
	it.each([
		['2026-12-11', 0, 'Dec 2026'],
		['2026-12-11', 1, 'Jan 2027'],
		['2026-01-31', 1, 'Feb 2026'],
		['2026-12-11', 27, 'Mar 2029'],
		['2026-12-11', 360, 'Dec 2056'],
	])('monthYearAfter(%s, %i) is %s', (today, n, out) =>
		expect(monthYearAfter(today, n)).toBe(out),
	);
	it('labels', () => {
		expect(monthName('2026-12-11')).toBe('December');
		expect(monthDayLabel('2026-12-03')).toBe('Dec 3');
		// A file written by hand or by another program can hold a date that isn't real: show it as stored.
		expect(monthDayLabel('2026-13-01')).toBe('2026-13-01');
		expect(monthDayLabel('2026-00-10')).toBe('2026-00-10');
		expect(localToday(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
		expect(isYmd('2026-02-29')).toBe(false);
		expect(isYmd('2028-02-29')).toBe(true);
		expect(isYmd('2026-2-1')).toBe(false);
	});
	it('monthYearLabel and expenseDateLabel', () => {
		expect(monthYearLabel('2026-11')).toBe('November 2026');
		expect(expenseDateLabel('2026-02-10')).toBe('Feb 10, 2026');
		expect(expenseDateLabel('2026-02-30')).toBe('2026-02-30');
	});
});

describe('daysBetween', () => {
	it.each([
		['2026-01-29', '2026-02-01', 3],
		['2026-02-01', '2026-01-29', 3],
		['2025-12-31', '2026-01-01', 1],
		['2026-03-07', '2026-03-09', 2],
		['2026-05-05', '2026-05-05', 0],
	])('%s to %s is %i days', (a, b, days) => {
		expect(daysBetween(a, b)).toBe(days);
	});

	it('gives NaN when either date is not a real one', () => {
		expect(daysBetween('2026-02-31', '2026-03-01')).toBeNaN();
		expect(daysBetween('2026-03-01', '')).toBeNaN();
	});
});
