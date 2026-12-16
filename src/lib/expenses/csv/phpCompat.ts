import { intRound } from '$lib/format/phpMath';

const NUMBER_PREFIX = /^[ \t\n\r\v\f]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/;

/** PHP's `(float)` cast of a string: leading whitespace, sign, digits, optional exponent; 0 when there is no number. */
export function phpFloat(s: string): number {
	const match = NUMBER_PREFIX.exec(s);
	return match ? Number(match[1]) : 0;
}

/** PHP's `trim()` with its default characters only: space, tab, newline, carriage return, NUL and vertical tab. */
export function phpTrim(s: string): string {
	return s.replace(/^[ \t\n\r\0\x0B]+/, '').replace(/[ \t\n\r\0\x0B]+$/, '');
}

/** PHP 8's `strtolower`: lowercases A-Z only. */
export function asciiLower(s: string): string {
	return s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
}

/** `(int) round($amount * 100)` with PHP's rounding; the parser and `amountCents` both go through it. */
export function centsFromFloat(amount: number): number {
	return intRound(amount * 100);
}

/** `(int) round(abs((float) $raw) * 100)`, as the old importer computed it. */
export function amountCents(raw: string): number {
	return centsFromFloat(Math.abs(phpFloat(raw)));
}
