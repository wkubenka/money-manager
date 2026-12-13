import { dollarsToCents, isNumeric, sanitizeMoneyInput } from '$lib/format/money';

export type Validated<T, K extends string> =
  | { ok: true; values: T }
  | { ok: false; errors: Partial<Record<K, string>> };

export const TOO_LONG = 'Keep the name to 255 characters or fewer.';
export const TOO_LARGE = 'That amount is too large.';

/** Cents for a numeric dollar string, or TOO_LARGE when they are not a safe integer. */
function centsOrTooLarge(s: string): { cents: number } | { error: string } {
  const cents = dollarsToCents(s);
  return Number.isSafeInteger(cents) ? { cents } : { error: TOO_LARGE };
}

/** Returns an error message, or null when the name is fine. */
export function nameError(name: string, requiredMessage: string): string | null {
  if (name === '') return requiredMessage;
  if ([...name].length > 255) return TOO_LONG;
  return null;
}

/** A required money amount with a $0.01 minimum; returns cents or an error. */
export function requiredAmount(
  raw: string,
  messages: { required: string; numeric: string; min: string },
): { cents: number } | { error: string } {
  const s = sanitizeMoneyInput(raw);
  if (s === '') return { error: messages.required };
  if (!isNumeric(s)) return { error: messages.numeric };
  if (Number(s) < 0.01) return { error: messages.min };
  return centsOrTooLarge(s);
}

/** An optional money amount (blank is 0) that cannot be negative. */
export function optionalAmount(raw: string): { cents: number } | { error: string } {
  const s = sanitizeMoneyInput(raw);
  if (s === '') return { cents: 0 };
  if (!isNumeric(s)) return { error: 'Enter an amount, like 500.00.' };
  if (Number(s) < 0) return { error: "This can't be negative." };
  return centsOrTooLarge(s);
}

/** An optional money amount (blank is null) that cannot be negative. */
export function optionalAmountOrNull(raw: string): { cents: number | null } | { error: string } {
  const s = sanitizeMoneyInput(raw);
  if (s === '') return { cents: null };
  if (!isNumeric(s)) return { error: 'Enter an amount, like 150.00.' };
  if (Number(s) < 0) return { error: "This can't be negative." };
  return centsOrTooLarge(s);
}
