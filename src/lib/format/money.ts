// Money helpers that reproduce the old app's PHP output (number_format, is_numeric,
// (int) round($v * 100)). Integer and decimal-string arithmetic only; no float rounding.

const WS = '[ \\t\\n\\r\\v\\f]*';
const NUMERIC = new RegExp(`^${WS}[+-]?(\\d+(\\.\\d*)?|\\.\\d+)([eE][+-]?\\d+)?${WS}$`);
const PLAIN_DECIMAL = /^[+-]?\d*(\.\d*)?$/;

function withThousands(n: number): string {
	return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** `number_format(cents / 100, decimals)`: rounds half away from zero, never prints "-0". */
export function formatCents(cents: number, decimals: 0 | 1 | 2 = 0): string {
	const abs = Math.abs(cents);
	const unit = 10 ** (2 - decimals);
	const r = unit === 1 ? abs : Math.floor((2 * abs + unit) / (2 * unit));
	const scale = 10 ** decimals;
	let out = withThousands(Math.floor(r / scale));
	if (decimals > 0) out += '.' + String(r % scale).padStart(decimals, '0');
	return cents < 0 && r !== 0 ? '-' + out : out;
}

/** `'$' . format_cents(...)`: a negative prints as `$-500`. */
export function rawDollars(cents: number, decimals: 0 | 1 | 2 = 0): string {
	return '$' + formatCents(cents, decimals);
}

/** Whole dollars, e.g. `$1,234` or `−$1,234` (U+2212). */
export function formatDollars(cents: number): string {
	const body = '$' + formatCents(Math.abs(cents));
	return cents < 0 && formatCents(cents) !== '0' ? '−' + body : body;
}

/** Strips `,`, `$` and the ASCII space, like `sanitize_money_input`. */
export function sanitizeMoneyInput(value: string): string {
	return value.replace(/[,$ ]/g, '');
}

/** PHP `is_numeric`. */
export function isNumeric(value: string): boolean {
	return NUMERIC.test(value);
}

/** PHP `(int) round($value * 100)`; the value must be numeric. */
export function dollarsToCents(value: string): number {
	const s = value.replace(/^[ \t\n\r\v\f]+|[ \t\n\r\v\f]+$/g, '');
	if (PLAIN_DECIMAL.test(s)) {
		const negative = s.startsWith('-');
		const unsigned = s.replace(/^[+-]/, '');
		const [whole = '', fraction = ''] = unsigned.split('.');
		const digits = fraction.padEnd(3, '0');
		let cents = (whole === '' ? 0 : Number(whole)) * 100 + Number(digits.slice(0, 2));
		if (Number(digits[2]) >= 5) cents += 1;
		return cents === 0 ? 0 : negative ? -cents : cents;
	}
	const n = Number(s);
	const cents = Math.sign(n) * Math.round(Math.abs(n) * 100);
	return cents === 0 ? 0 : cents;
}

/** Pre-fill text for an input: `String(cents / 100)`. */
export function centsToInput(cents: number): string {
	return String(cents / 100);
}

/** PHP float-to-string for percents; -0 prints as `0`. */
export function formatPercent(percent: number): string {
	return String(percent + 0);
}
