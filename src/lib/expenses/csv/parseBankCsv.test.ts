import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CSV_BAD_QUOTES, CSV_EMPTY, CSV_NO_COLUMNS, parseBankCsv, splitCsv, type ParsedCsv } from './parseBankCsv';

const FIXTURES = resolve(process.cwd(), 'src/lib/expenses/fixtures');
const golden = JSON.parse(readFileSync(join(FIXTURES, 'expenses-csv.golden.json'), 'utf8')) as {
	files: Record<string, { feedback: string | null; columns: unknown; passedFilters: number; rows: unknown[] }>;
};

async function ok(text: string) {
	const parsed = await parseBankCsv(text);
	if (!parsed.ok) throw new Error(`expected ok, got: ${parsed.feedback}`);
	return parsed;
}

function merchants(parsed: ParsedCsv): string[] {
	return parsed.ok ? parsed.rows.map((r) => r.merchant) : [];
}

describe('parseBankCsv against the PHP goldens', () => {
	it('matches the PHP goldens for every fixture', async () => {
		const names = Object.keys(golden.files);
		expect(names.length).toBeGreaterThan(0);
		for (const name of names) {
			const expected = golden.files[name];
			const parsed = await parseBankCsv(readFileSync(join(FIXTURES, name), 'utf8'));
			if (expected.feedback !== null) {
				expect(parsed, name).toEqual({ ok: false, feedback: expected.feedback });
				continue;
			}
			expect(parsed.ok, name).toBe(true);
			if (!parsed.ok) continue;
			expect(parsed.columns, name).toEqual(expected.columns);
			expect(parsed.passedFilters, name).toBe(expected.passedFilters);
			expect(parsed.rows, name).toEqual(expected.rows);
			expect(parsed.unreadableDates, name).toBe(0);
		}
	});
});

describe('header detection', () => {
	it('detects Date, Description and Amount', async () => {
		const p = await ok('Date,Description,Amount\n2026-02-01,Corner Cafe,5.50\n2026-02-02,Book Shop,42.99\n');
		expect(p.columns).toEqual({ date: 0, merchant: 1, amount: 2, reference: null, status: null });
		expect(p.rows.map((r) => [r.merchant, r.cents])).toEqual([
			['Corner Cafe', 550],
			['Book Shop', 4299]
		]);
	});

	it('detects Transaction Date, Merchant and Debit', async () => {
		const p = await ok('Transaction Date,Merchant,Debit\n2026-02-05,Hardware Hut,15.00\n');
		expect(p.rows).toHaveLength(1);
		expect(p.rows[0].merchant).toBe('Hardware Hut');
	});

	it('detects Posting Date', async () => {
		const p = await ok('Posting Date,Description,Amount\n2/10/2026,Electric Bill,-105.52\n');
		expect(p.rows).toHaveLength(1);
		expect(p.rows[0]).toMatchObject({ merchant: 'Electric Bill', date: '2026-02-10', cents: 10552 });
	});

	it('detects Posted Date and Payee', async () => {
		const p = await ok('Posted Date,Payee,Amount\n2026-02-10,Taco Stand,-20.66\n');
		expect(p.columns).toMatchObject({ date: 0, merchant: 1, amount: 2 });
	});

	it('lets the first candidate win when two headers match', async () => {
		const p = await ok('Posted Date,Date,Description,Amount\n2026-02-10,2026-02-11,Taco Stand,1.00\n');
		expect(p.columns.date).toBe(1);
		expect(p.rows[0].date).toBe('2026-02-11');
	});

	it('trims and lowercases headers', async () => {
		const p = await ok(' DATE ,\tDescription\t,AMOUNT\n2026-02-10,Taco Stand,1.00\n');
		expect(p.columns).toMatchObject({ date: 0, merchant: 1, amount: 2 });
	});

	it("doesn't take Posting Status as a status column", async () => {
		const p = await ok('Date,Description,Amount,Posting Status\n2026-02-10,Taco Stand,1.00,Pending\n');
		expect(p.columns.status).toBeNull();
		expect(p.rows).toHaveLength(1);
	});

	it('detects reference columns', async () => {
		const p = await ok('Date,Description,Amount,Transaction ID\n2026-02-10,Taco Stand,1.00,T-1\n');
		expect(p.columns.reference).toBe(3);
	});
});

describe('row rules', () => {
	it('keeps Cleared (any case, padded) and skips Pending', async () => {
		const p = await ok(
			'Status,Date,Description,Amount\nCleared,2026-02-01,A One,1.00\nPending,2026-02-02,B Two,2.00\n cleared ,2026-02-03,C Three,3.00\n'
		);
		expect(merchants(p)).toEqual(['A One', 'C Three']);
		expect(p.passedFilters).toBe(2);
	});

	it('makes negative amounts positive', async () => {
		const p = await ok('Date,Description,Amount\n2026-02-01,Corner Cafe,-5.50\n');
		expect(p.rows[0].cents).toBe(550);
	});

	it('skips credits only in a file with negatives', async () => {
		const withNeg = await ok(
			'Posted Date,Payee,Amount\n2026-02-01,Taco Stand,-20.66\n2026-02-02,Statement Credit,29.59\n2026-02-03,Choc Shop,-24.00\n'
		);
		expect(merchants(withNeg)).toEqual(['Taco Stand', 'Choc Shop']);
		const allPositive = await ok('Date,Description,Amount\n2026-02-01,One Shop,1.00\n2026-02-02,Two Shop,2.00\n');
		expect(merchants(allPositive)).toEqual(['One Shop', 'Two Shop']);
	});

	it('skips zero rows', async () => {
		const p = await ok('Date,Description,Amount\n2026-02-01,Refund,0.00\n2026-02-02,Corner Cafe,5.50\n');
		expect(merchants(p)).toEqual(['Corner Cafe']);
	});

	it('reads dollar signs and commas', async () => {
		const p = await ok('Date,Description,Amount\n2026-02-01,Big Buy,"$1,500.99"\n');
		expect(p.rows[0].cents).toBe(150099);
	});

	it('skips short rows', async () => {
		const p = await ok('Date,Description,Amount\n2026-02-01,Short\n\n2026-02-02,Corner Cafe,5.50\n');
		expect(merchants(p)).toEqual(['Corner Cafe']);
		expect(p.passedFilters).toBe(1);
	});

	it('uses a bank reference as-is when present', async () => {
		const p = await ok('Date,Description,Amount,Reference Number\n2026-02-01,Corner Cafe,5.50, REF-12345 \n');
		expect(p.rows[0].referenceNumber).toBe('REF-12345');
	});

	it('gives identical rows different references', async () => {
		const p = await ok('Date,Description,Amount\n2026-02-01,Corner Cafe,5.50\n2026-02-01,Corner Cafe,5.50\n');
		const [a, b] = p.rows.map((r) => r.referenceNumber);
		expect(a).toMatch(/^[0-9a-f]{32}$/);
		expect(b).toMatch(/^[0-9a-f]{32}$/);
		expect(a).not.toBe(b);
	});

	it('hashes when the reference is "0" or blank', async () => {
		const p = await ok('Date,Description,Amount,Ref\n2026-02-01,Zero Ref,1.00,0\n2026-02-02,Blank Ref,2.00,\n');
		expect(p.rows.map((r) => r.referenceNumber)).toEqual([
			expect.stringMatching(/^[0-9a-f]{32}$/),
			expect.stringMatching(/^[0-9a-f]{32}$/)
		]);
	});

	it('skips and counts unreadable dates without changing the references of the rows that remain', async () => {
		// A skipped row can't shift an occurrence counter: rows with the same key have identical fields, date included.
		const text =
			'Date,Description,Amount\n,Corner Cafe,5.50\nDec 9 2026,Corner Cafe,5.50\n2026-02-01,Corner Cafe,5.50\n2026-02-01,Corner Cafe,5.50\n';
		const p = await ok(text);
		expect(p.unreadableDates).toBe(2);
		expect(p.rows).toHaveLength(2);
		const solo = await ok('Date,Description,Amount\n2026-02-01,Corner Cafe,5.50\n');
		expect(p.rows[0].referenceNumber).toBe(solo.rows[0].referenceNumber);
	});

	it('trims the date before reading it', async () => {
		const p = await ok('Date,Description,Amount\n" 2026-02-01 ",Corner Cafe,5.50\n');
		expect(p.rows[0].date).toBe('2026-02-01');
		expect(p.unreadableDates).toBe(0);
	});

	it('counts passedFilters before the credit, zero and date skips', async () => {
		const p = await ok(
			'Date,Description,Amount\n2026-02-01,Spend One,-5.00\n2026-02-02,Credit,5.00\n2026-02-03,Zero,0.00\nbad,Bad Date,-1.00\n2026-02-04,Short\n'
		);
		expect(p.passedFilters).toBe(4);
		expect(p.rows).toHaveLength(1);
		expect(p.unreadableDates).toBe(1);
	});

	it('strips a BOM', async () => {
		const p = await ok(
			'﻿Status,Date,Description,Amount\nCleared,2026-02-01,A One,1.00\nPending,2026-02-02,B Two,2.00\n'
		);
		expect(p.columns.status).toBe(0);
		expect(merchants(p)).toEqual(['A One']);
	});

	it('skips absurd amounts', async () => {
		const p = await ok(
			'Date,Description,Amount\n2026-02-01,Huge,1e30\n2026-02-02,Infinite,INF\n2026-02-03,Overflow,1e309\n2026-02-04,Corner Cafe,5.50\n'
		);
		expect(merchants(p)).toEqual(['Corner Cafe']);
	});
});

describe('line endings', () => {
	it('splits on LF and strips one trailing CR per record', () => {
		expect(splitCsv('a,b\r\nc,d\ne,f\r\n')).toEqual([['a', 'b'], ['c', 'd'], ['e', 'f'], ['']]);
	});

	it('strips only one CR', () => {
		expect(splitCsv('a,b\r\r\n')).toEqual([['a', 'b\r'], ['']]);
	});
});

describe('known differences from fgetcsv', () => {
	it('drops a space after a closing quote', () => {
		// fgetcsv keeps it and gives "abc "; Papa gives "abc" with no error.
		expect(splitCsv('"abc" ,x')).toEqual([['abc', 'x']]);
	});

	it('keeps a backslash before a quote literally and ends the field at the quote', () => {
		// fgetcsv treats \" as an escaped quote; Papa treats the backslash as text.
		expect(splitCsv('"a\\"b",c')).toEqual([['a\\"b', 'c']]);
	});

	it('refuses a file with a backslash-escaped quote', async () => {
		expect(await parseBankCsv('Date,Description,Amount\n2026-02-01,"a\\"b",5.50\n')).toEqual({
			ok: false,
			feedback: CSV_BAD_QUOTES
		});
	});

	it('keeps spaces before an opening quote', () => {
		// fgetcsv drops the spaces and reads "y" as quoted.
		expect(splitCsv('x, "y"')).toEqual([['x', ' "y"']]);
	});

	it('still parses a file with a space before an opening quote', async () => {
		const p = await ok('Date,Description,Amount\n2026-02-01, "Corner Cafe",5.50\n');
		expect(p.rows).toHaveLength(1);
		expect(p.rows[0].cents).toBe(550);
	});

	it('a stray quote refuses the file', async () => {
		const text = [
			'Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit',
			'2026-02-01,2026-02-02,1234,Corner Cafe,Dining,5.50,',
			'2026-02-03,2026-02-04,1234,"BIG" SALE STORE,Shopping,20.00,',
			'2026-02-05,2026-02-06,1234,Gas Stop,Gas,30.00,',
			''
		].join('\n');
		expect(await parseBankCsv(text)).toEqual({ ok: false, feedback: CSV_BAD_QUOTES });
	});

	it('an unclosed quote in a Citi-layout file refuses the file', async () => {
		const text = [
			'Status,Date,Description,Debit,Credit',
			'Cleared,12/01/2026,Corner Cafe,5.50,',
			'Cleared,12/02/2026,"Unclosed Store,20.00,',
			'Cleared,12/03/2026,Gas Stop,30.00,',
			''
		].join('\n');
		expect(await parseBankCsv(text)).toEqual({ ok: false, feedback: CSV_BAD_QUOTES });
	});
});

describe('files the parser was not written for', () => {
	it('gives CSV_EMPTY for empty text, or text that is only a BOM', async () => {
		expect(await parseBankCsv('')).toEqual({ ok: false, feedback: CSV_EMPTY });
		expect(await parseBankCsv('﻿')).toEqual({ ok: false, feedback: CSV_EMPTY });
	});

	it('accepts a header-only file with no rows', async () => {
		const p = await ok('Date,Description,Amount\n');
		expect(p.rows).toEqual([]);
		expect(p.passedFilters).toBe(0);
	});

	it('does not read semicolon-separated files', async () => {
		expect(await parseBankCsv('Date;Description;Amount\n2026-02-01;Corner Cafe;5.50\n')).toEqual({
			ok: false,
			feedback: CSV_NO_COLUMNS
		});
	});

	it('does not read a PDF', async () => {
		expect(await parseBankCsv('%PDF-1.7\n%âãÏÓ\n1 0 obj\n<< /Type /Catalog >>\nendobj\n')).toEqual({
			ok: false,
			feedback: CSV_NO_COLUMNS
		});
	});

	it("does not read a fourth bank's headers", async () => {
		expect(await parseBankCsv('Trans. Date,Details,Value\n2026-02-01,Corner Cafe,5.50\n')).toEqual({
			ok: false,
			feedback: CSV_NO_COLUMNS
		});
	});
});
