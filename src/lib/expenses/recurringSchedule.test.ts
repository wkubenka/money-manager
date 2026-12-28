import { describe, expect, it } from 'vitest';
import { dueDate, dueMonths, firstDueMonth, nextMonth } from './recurringSchedule';

describe('dueDate', () => {
	it('is the day, or the last day of a shorter month', () => {
		expect(dueDate('2026-12', 5)).toBe('2026-12-05');
		expect(dueDate('2026-11', 31)).toBe('2026-11-30');
		expect(dueDate('2027-02', 31)).toBe('2027-02-28');
		expect(dueDate('2028-02', 30)).toBe('2028-02-29');
	});
});

describe('nextMonth', () => {
	it('crosses the year', () => {
		expect(nextMonth('2026-08')).toBe('2026-09');
		expect(nextMonth('2026-12')).toBe('2027-01');
	});
});

describe('firstDueMonth', () => {
	it('counts today, and waits for next month once the day has passed', () => {
		expect(firstDueMonth(27, '2026-12-27', null)).toBe('2026-12');
		expect(firstDueMonth(30, '2026-12-27', null)).toBe('2026-12');
		expect(firstDueMonth(1, '2026-12-27', null)).toBe('2027-01');
		expect(firstDueMonth(31, '2027-02-28', null)).toBe('2027-02');
	});

	it('never picks a month already added', () => {
		expect(firstDueMonth(30, '2026-12-27', '2026-12')).toBe('2027-01');
		expect(firstDueMonth(30, '2026-12-27', '2026-11')).toBe('2026-12');
		// Added by a Mac whose clock was ahead.
		expect(firstDueMonth(30, '2026-12-27', '2027-02')).toBe('2027-03');
	});
});

describe('dueMonths', () => {
	it('lists every month due by today, oldest first', () => {
		expect(dueMonths('2026-11', 1, '2027-01-01')).toEqual(['2026-11', '2026-12', '2027-01']);
		expect(dueMonths('2026-12', 27, '2026-12-27')).toEqual(['2026-12']);
		expect(dueMonths('2026-12', 28, '2026-12-27')).toEqual([]);
	});

	// Another program may have written the file. Stepping on from these would never end, or give dates that don't exist.
	it.each(['', '2026', '2026-00', '2026-13', '2026-1', '2026-12-01', 'soon'])('has none for a month that is not real: "%s"', (month) => {
		expect(dueMonths(month, 1, '2026-01-01')).toEqual([]);
	});
});
