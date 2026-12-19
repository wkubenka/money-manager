import { xxhash128 } from 'hash-wasm';
import Papa from 'papaparse';
import type { Ymd } from '$lib/format/dates';
import { readCsvDate } from './csvDate';
import { asciiLower, centsFromFloat, phpFloat, phpTrim } from './phpCompat';

export const CSV_UNREADABLE = 'Could not read the file.';
export const CSV_EMPTY = 'The file appears to be empty.';
export const CSV_BAD_QUOTES = "Some rows in this file have a quote mark out of place, so it couldn't be read safely.";
export const CSV_NO_COLUMNS = 'Could not detect Date, Description, or Amount columns in this file.';

export interface CsvColumns {
	date: number;
	merchant: number;
	amount: number;
	reference: number | null;
	status: number | null;
}

export interface CsvRow {
	date: Ymd;
	merchant: string;
	cents: number;
	referenceNumber: string;
}

export type ParsedCsv =
	| { ok: false; feedback: string }
	| { ok: true; columns: CsvColumns; rows: CsvRow[]; passedFilters: number; unreadableDates: number };

const DATE_HEADERS = ['date', 'transaction date', 'posted date', 'posting date', 'post date'];
const MERCHANT_HEADERS = ['description', 'merchant', 'name', 'memo', 'payee', 'transaction'];
const AMOUNT_HEADERS = ['amount', 'debit', 'total', 'charge'];
const REFERENCE_HEADERS = ['reference number', 'transaction id', 'reference', 'ref'];
const STATUS_HEADERS = ['status'];

const stripBom = (text: string) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/**
 * Papa Parse with every option pinned, after the BOM is stripped. The line break is pinned to LF, as
 * fgetcsv splits, and one trailing CR is stripped from each record's last field, as fgetcsv trims
 * the line's ending. Papa's own guess would pick one break for the whole file and misread mixed files.
 */
function papaParse(text: string) {
	const result = Papa.parse<string[]>(stripBom(text), {
		newline: '\n',
		delimiter: ',',
		quoteChar: '"',
		escapeChar: '"',
		header: false,
		dynamicTyping: false,
		skipEmptyLines: false
	});
	for (const record of result.data) {
		const last = record.length - 1;
		if (last >= 0 && record[last].endsWith('\r')) record[last] = record[last].slice(0, -1);
	}
	return result;
}

/** Splits CSV text into rows of fields: BOM stripped, then Papa Parse with every option pinned. */
export function splitCsv(text: string): string[][] {
	return papaParse(text).data;
}

function detectColumn(headers: string[], candidates: string[]): number | null {
	for (const candidate of candidates) {
		const index = headers.indexOf(candidate);
		if (index !== -1) return index;
	}
	return null;
}

/** PHP truthiness of a string: neither "" nor "0". */
const truthy = (s: string) => s !== '' && s !== '0';

interface RawRow {
	rawAmount: number;
	merchant: string;
	dateStr: string;
	bankRef: string | null;
	fields: string[];
}

/** A port of the old `CsvExpenseImporter::parse`, steps 1 to 9 (no database). */
export async function parseBankCsv(text: string): Promise<ParsedCsv> {
	if (stripBom(text) === '') return { ok: false, feedback: CSV_EMPTY };
	const { data: records, errors } = papaParse(text);
	if (errors.some((e) => e.type === 'Quotes')) return { ok: false, feedback: CSV_BAD_QUOTES };
	if (records.length === 0) return { ok: false, feedback: CSV_EMPTY };

	const headers = records[0].map((h) => asciiLower(phpTrim(h)));
	const date = detectColumn(headers, DATE_HEADERS);
	const merchant = detectColumn(headers, MERCHANT_HEADERS);
	const amount = detectColumn(headers, AMOUNT_HEADERS);
	if (date === null || merchant === null || amount === null) return { ok: false, feedback: CSV_NO_COLUMNS };
	const columns: CsvColumns = {
		date,
		merchant,
		amount,
		reference: detectColumn(headers, REFERENCE_HEADERS),
		status: detectColumn(headers, STATUS_HEADERS)
	};
	const requiredColCount = Math.max(date, merchant, amount);

	const rawRows: RawRow[] = [];
	let hasNegativeAmounts = false;
	for (const fields of records.slice(1)) {
		if (fields.length <= requiredColCount) continue;
		if (columns.status !== null && columns.status < fields.length) {
			if (asciiLower(phpTrim(fields[columns.status])) !== 'cleared') continue;
		}
		const rawAmount = phpFloat(fields[amount].replace(/[,$ ]/g, ''));
		if (rawAmount < 0) hasNegativeAmounts = true;
		rawRows.push({
			rawAmount,
			merchant: phpTrim(fields[merchant]),
			dateStr: phpTrim(fields[date]),
			bankRef:
				columns.reference !== null && columns.reference < fields.length ? phpTrim(fields[columns.reference]) : null,
			fields
		});
	}

	const occurrences = new Map<string, number>();
	const rows: CsvRow[] = [];
	let unreadableDates = 0;
	for (const raw of rawRows) {
		if (hasNegativeAmounts && raw.rawAmount > 0) continue;
		const absolute = Math.abs(raw.rawAmount);
		if (absolute <= 0 || !Number.isFinite(absolute)) continue;
		const cents = centsFromFloat(absolute);
		if (!Number.isSafeInteger(cents)) continue;
		const ymd = readCsvDate(raw.dateStr);
		if (ymd === null) {
			unreadableDates++;
			continue;
		}
		let referenceNumber: string;
		if (raw.bankRef !== null && truthy(raw.bankRef)) {
			referenceNumber = raw.bankRef;
		} else {
			const key = raw.fields.join('|');
			const n = (occurrences.get(key) ?? 0) + 1;
			occurrences.set(key, n);
			referenceNumber = await xxhash128(`${key}|${n}`);
		}
		rows.push({ date: ymd, merchant: raw.merchant, cents, referenceNumber });
	}

	return { ok: true, columns, rows, passedFilters: rawRows.length, unreadableDates };
}
