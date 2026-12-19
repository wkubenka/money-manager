import { describe, expect, it } from 'vitest';
import { CSV_TOO_LARGE, MAX_CSV_BYTES, csvSizeError, decodeCsvBytes, isFileDrag } from './readCsvFile';
import { splitCsv } from './parseBankCsv';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('csvSizeError', () => {
	it('allows exactly the limit and refuses one byte more', () => {
		expect(csvSizeError(MAX_CSV_BYTES)).toBeNull();
		expect(csvSizeError(MAX_CSV_BYTES + 1)).toBe(CSV_TOO_LARGE);
	});
});

describe('decodeCsvBytes', () => {
	it('decodes UTF-8', () => {
		expect(decodeCsvBytes(bytes('CAFÉ ☕'))).toBe('CAFÉ ☕');
	});

	it('refuses Latin-1 bytes', () => {
		expect(decodeCsvBytes(new Uint8Array([0x43, 0x41, 0x46, 0xc9]))).toBeNull();
	});

	it('a BOM never reaches the header', () => {
		expect(splitCsv(decodeCsvBytes(bytes('﻿Status,Date\n'))!)[0][0]).toBe('Status');
	});
});

describe('isFileDrag', () => {
	it('is true only for drags carrying files', () => {
		expect(isFileDrag(['Files'])).toBe(true);
		expect(isFileDrag(['text/plain'])).toBe(false);
		expect(isFileDrag(undefined)).toBe(false);
	});
});
