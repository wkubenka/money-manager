import { describe, expect, it } from 'vitest';
import {
	ageOn,
	isYmd,
	localToday,
	monthBounds,
	monthDayLabel,
	monthName,
	monthYearAfter,
	parseTypedDate,
	typedDate,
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
		expect(localToday(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
		expect(isYmd('2026-02-29')).toBe(false);
		expect(isYmd('2028-02-29')).toBe(true);
		expect(isYmd('2026-2-1')).toBe(false);
	});
	it.each([
		['05/15/1990', '1990-05-15'],
		['5/15/1990', '1990-05-15'],
		['5/5/1990', '1990-05-05'],
		['05151990', '1990-05-15'],
		['05-15-1990', '1990-05-15'],
		['5.15.1990', '1990-05-15'],
		[' 05/15/1990 ', '1990-05-15'],
		['1990-05-15', '1990-05-15'],
		['02/29/2000', '2000-02-29'],
	])('parseTypedDate(%j) is %s', (text, ymd) => expect(parseTypedDate(text)).toBe(ymd));
	it.each(['', '13/01/1990', '00/10/1990', '02/30/1990', '02/29/2023', '5/15/90', '0515199', '051519901', 'May 15 1990', '1990/05/15', '5//15/1990'])(
		'parseTypedDate(%j) is null',
		(text) => expect(parseTypedDate(text)).toBeNull(),
	);
	it('typedDate shows a stored date as MM/DD/YYYY', () => {
		expect(typedDate('1990-05-15')).toBe('05/15/1990');
		expect(typedDate('2000-02-29')).toBe('02/29/2000');
		expect(parseTypedDate(typedDate('1985-03-02'))).toBe('1985-03-02');
	});
});
