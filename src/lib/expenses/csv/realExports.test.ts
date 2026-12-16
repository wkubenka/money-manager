import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseBankCsv } from './parseBankCsv';
import { decodeCsvBytes } from './readCsvFile';

interface GoldenFile {
	feedback: string | null;
	columns: unknown;
	passedFilters: number;
	rows: Record<string, unknown>[];
}

const dir = process.env.ASTUTE_BANK_CSV_DIR;

// Real bank data: this test must never print a field value, even on failure. Mismatches are plain
// strings naming only the file's 1-based position in the sorted list (never its name, which can carry account digits), the row index and the field.
describe.skipIf(!dir)("the author's real exports", () => {
	it('match the old PHP parser row for row', async () => {
		const php = process.env.PHP_BIN ?? '/usr/local/opt/php@8.3/bin/php';
		// Anything thrown below could quote real text (PHP output, stderr, a parser error), so every
		// call that touches real data is wrapped and reports only a fixed message or a file position.
		let golden: { files: Record<string, GoldenFile> };
		try {
			golden = JSON.parse(
				execFileSync(php, ['scripts/parity/expenses-csv.php', dir!], {
					encoding: 'utf8',
					stdio: ['ignore', 'pipe', 'ignore']
				})
			) as { files: Record<string, GoldenFile> };
		} catch {
			throw new Error('PHP golden script failed');
		}
		const mismatches: string[] = [];
		const names = Object.keys(golden.files).sort();
		if (names.length === 0) mismatches.push('no files found in the folder');
		for (const [index, name] of names.entries()) {
			const label = `file ${index + 1}`;
			const expected = golden.files[name];
			let bytes: Uint8Array;
			try {
				bytes = readFileSync(join(dir!, name));
			} catch {
				mismatches.push(`${label}: could not be read`);
				continue;
			}
			const text = decodeCsvBytes(bytes);
			if (text === null) {
				mismatches.push(`${label}: not UTF-8`);
				continue;
			}
			let parsed: Awaited<ReturnType<typeof parseBankCsv>>;
			try {
				parsed = await parseBankCsv(text);
			} catch {
				mismatches.push(`${label}: parser threw`);
				continue;
			}
			if (!parsed.ok) {
				if (expected.feedback !== parsed.feedback) mismatches.push(`${label}: feedback`);
				continue;
			}
			if (expected.feedback !== null) {
				mismatches.push(`${label}: feedback`);
				continue;
			}
			if (JSON.stringify(expected.columns) !== JSON.stringify(parsed.columns)) mismatches.push(`${label}: columns`);
			if (expected.passedFilters !== parsed.passedFilters) mismatches.push(`${label}: passedFilters`);
			if (expected.rows.length !== parsed.rows.length) {
				mismatches.push(`${label}: rows ${expected.rows.length} vs ${parsed.rows.length}`);
			}
			const count = Math.min(expected.rows.length, parsed.rows.length);
			for (let i = 0; i < count; i++) {
				for (const field of ['date', 'merchant', 'cents', 'referenceNumber'] as const) {
					if (expected.rows[i][field] !== parsed.rows[i][field]) mismatches.push(`${label} row ${i}: ${field}`);
				}
			}
		}
		expect(mismatches).toEqual([]);
	});
});
