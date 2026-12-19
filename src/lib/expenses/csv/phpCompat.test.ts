import { describe, expect, it } from 'vitest';
import golden from '../fixtures/expenses-csv.golden.json';
import { amountCents, asciiLower, phpFloat, phpTrim } from './phpCompat';

/** The golden writes non-finite floats as strings, because PHP's json_encode cannot write them. */
function fromGolden(out: number | string): number {
	if (out === 'INF') return Infinity;
	if (out === '-INF') return -Infinity;
	if (out === 'NAN') return NaN;
	return out as number;
}

describe('phpCompat', () => {
	it("matches PHP's float cast", () => {
		for (const { in: input, out } of golden.floatCast) {
			expect(phpFloat(input), JSON.stringify(input)).toBe(fromGolden(out));
		}
	});

	it("matches PHP's cents", () => {
		for (const { in: input, out } of golden.cents) {
			// Past 2^53 PHP's out-of-range (int) cast wraps, and Task 9 skips such rows as unsafe anyway.
			const scaled = phpFloat(input) * 100;
			if (!Number.isFinite(scaled) || Math.abs(scaled) >= 2 ** 53) continue;
			expect(amountCents(input), JSON.stringify(input)).toBe(out);
		}
	});

	it('phpTrim leaves non-breaking spaces', () => {
		expect(phpTrim(' x ')).toBe(' x');
	});

	it('phpTrim trims only the six PHP characters', () => {
		expect(phpTrim(' \t\n\r\0\x0B x \0\x0B')).toBe('x');
		expect(phpTrim('\fx')).toBe('\fx');
	});

	it('asciiLower leaves non-ASCII', () => {
		expect(asciiLower('ÉDate')).toBe('Édate');
	});
});
