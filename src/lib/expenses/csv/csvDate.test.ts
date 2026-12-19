import { describe, expect, it } from 'vitest';
import { readCsvDate } from './csvDate';

describe('readCsvDate', () => {
	it('reads YYYY-MM-DD', () => {
		expect(readCsvDate('2026-12-06')).toBe('2026-12-06');
	});

	it('reads M/D/YYYY with one or two digits', () => {
		expect(readCsvDate('12/09/2026')).toBe('2026-12-09');
		expect(readCsvDate('12/9/2026')).toBe('2026-12-09');
		expect(readCsvDate('1/2/2026')).toBe('2026-01-02');
	});

	it('rejects everything else', () => {
		for (const text of ['2/30/2026', '', 'Dec 9 2026', '2026/12/09', '12/9/26', '12-09-2026']) {
			expect(readCsvDate(text), JSON.stringify(text)).toBeNull();
		}
	});
});
