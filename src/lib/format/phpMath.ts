// PHP 8.3 numeric behaviour: round(), number_format(), and the Laravel `decimal:N` cast.
// This is the one place float rounding is allowed; everything here mirrors php-src.

import { isNumeric } from './money';

const POW10 = [
	1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16,
	1e17, 1e18, 1e19, 1e20, 1e21, 1e22,
];
const pow10 = (n: number) => (n >= 0 && n <= 22 ? POW10[n] : Math.pow(10, n));
const roundHelper = (v: number) => (v >= 0 ? Math.floor(v + 0.5) : Math.ceil(v - 0.5));

// Literal powers of ten 1e-8 ... 1e22, indexed by k + 8. Compared against, never computed.
const LOG_TABLE = [
	1e-8, 1e-7, 1e-6, 1e-5, 1e-4, 1e-3, 1e-2, 1e-1, 1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8,
	1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22,
];

/** php_intlog10abs: floor(log10(|v|)); PHP compares against exact powers of ten in range. */
function intLog10Abs(value: number): number {
	const v = Math.abs(value);
	if (v < 1e-8 || v > 1e22) return Math.floor(Math.log10(v));
	let k = 0;
	for (let i = 0; i < LOG_TABLE.length; i++) {
		if (LOG_TABLE[i] <= v) k = i;
		else break;
	}
	return k - 8;
}

/** PHP 8.3 `round()`, a port of `_php_math_round` (the abs(places) < 23 path). */
export function phpRound(value: number, places = 0): number {
	if (!Number.isFinite(value) || value === 0) return value;
	const precisionPlaces = 14 - intLog10Abs(value);
	const f1 = pow10(Math.abs(places));
	let tmp: number;
	if (precisionPlaces > places && precisionPlaces - 15 < places) {
		const f2 = pow10(Math.abs(precisionPlaces));
		tmp = roundHelper(precisionPlaces >= 0 ? value * f2 : value / f2);
		tmp = tmp / pow10(Math.abs(places - precisionPlaces));
	} else {
		tmp = places >= 0 ? value * f1 : value / f1;
		if (Math.abs(tmp) >= 1e15) return value;
	}
	tmp = roundHelper(tmp);
	return places > 0 ? tmp / f1 : tmp * f1;
}

/**
 * PHP `(int) round($value)`; never returns -0, and gives 0 for a non-finite value. The cast truncates, which matters for huge values that `round`
 * returns unrounded (1e15 and up after scaling).
 */
export function intRound(value: number): number {
	if (!Number.isFinite(value)) return 0; // PHP's (int) of INF or NAN is 0
	const r = Math.trunc(phpRound(value));
	return r === 0 ? 0 : r;
}

/** PHP `number_format($value, $decimals)` with `,` and `.`; never prints "-0". */
export function numberFormat(value: number, decimals: number): string {
	const rounded = phpRound(Math.abs(value), decimals);
	const fixed = fixedHalfEven(rounded, decimals);
	const [whole, fraction] = fixed.split('.');
	const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
	const out = fraction === undefined ? grouped : `${grouped}.${fraction}`;
	return value < 0 && rounded !== 0 ? '-' + out : out;
}

/**
 * `toFixed` for a value `phpRound` has already rounded. It differs from PHP's printf only on
 * exact binary ties (values past 1e15, which `phpRound` leaves alone): JS rounds those up, PHP
 * rounds half to even.
 */
function fixedHalfEven(value: number, decimals: number): string {
	const fixed = value.toFixed(decimals);
	const exact = value.toFixed(Math.min(100, decimals + 60));
	const cut = exact.length - (Math.min(100, decimals + 60) - decimals);
	const tail = exact.slice(cut);
	if (!/^50*$/.test(tail)) return fixed;
	const kept = exact.slice(0, decimals === 0 ? cut - 1 : cut);
	return Number(kept[kept.length - 1]) % 2 === 0 ? kept : fixed;
}

/** PHP's string form of an integer-valued float; -0 prints as `-0`. */
export function floatToString(value: number): string {
	return Object.is(value, -0) ? '-0' : String(value);
}

/**
 * The Laravel `decimal:N` cast: rounds half away from zero on the decimal text.
 * Accepts what `isNumeric` accepts after trimming; throws otherwise.
 */
export function toScale(value: string | number, places: number): string {
	const text = String(value).replace(/^[ \t\n\r\v\f]+|[ \t\n\r\v\f]+$/g, '');
	if (!isNumeric(text)) throw new Error(`Not a numeric value: ${JSON.stringify(String(value))}`);

	const negative = text.startsWith('-');
	const unsigned = text.replace(/^[+-]/, '');
	const [mantissa, exponentText = '0'] = unsigned.toLowerCase().split('e');
	const [whole = '', fraction = ''] = mantissa.split('.');
	const exponent = Number(exponentText);

	// All digits, with the decimal point after `pointAt` of them.
	let digits = whole + fraction;
	let pointAt = whole.length + exponent;
	if (pointAt < 0) {
		digits = '0'.repeat(-pointAt) + digits;
		pointAt = 0;
	}
	if (pointAt > digits.length) digits = digits.padEnd(pointAt, '0');

	let intPart = digits.slice(0, pointAt).replace(/^0+/, '');
	let fracPart = digits.slice(pointAt);
	const roundUp = fracPart.length > places && Number(fracPart[places]) >= 5;
	fracPart = fracPart.slice(0, places).padEnd(places, '0');

	let combined = intPart + fracPart;
	if (roundUp) combined = addOne(combined);
	combined = combined.padStart(places + 1, '0');
	intPart = combined.slice(0, combined.length - places).replace(/^0+(?=\d)/, '');
	fracPart = combined.slice(combined.length - places);

	const out = places > 0 ? `${intPart}.${fracPart}` : intPart;
	return negative && /[1-9]/.test(out) ? '-' + out : out;
}

/** Adds one to a string of decimal digits. */
function addOne(digits: string): string {
	const chars = (digits === '' ? '0' : digits).split('');
	let i = chars.length - 1;
	while (i >= 0) {
		if (chars[i] === '9') {
			chars[i] = '0';
			i--;
		} else {
			chars[i] = String(Number(chars[i]) + 1);
			return chars.join('');
		}
	}
	return '1' + chars.join('');
}
