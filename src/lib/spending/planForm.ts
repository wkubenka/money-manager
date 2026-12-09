import { centsToInput, dollarsToCents, isNumeric, sanitizeMoneyInput } from '$lib/format/money';
import type { Plan, PlanDetails } from './plans';

export interface PlanFormFields {
  name: string;
  monthlyIncome: string;
  grossMonthlyIncome: string;
  preTaxInvestments: string;
  fixedCostsMiscPercent: string;
}

export interface ItemFields {
  name: string;
  amount: string;
}

export type Validated<T, K extends string> =
  | { ok: true; values: T }
  | { ok: false; errors: Partial<Record<K, string>> };

export const EMPTY_PLAN_FORM: PlanFormFields = {
  name: '',
  monthlyIncome: '',
  grossMonthlyIncome: '',
  preTaxInvestments: '',
  fixedCostsMiscPercent: '15',
};

export function planFormFields(plan: Plan): PlanFormFields {
  return {
    name: plan.name,
    monthlyIncome: centsToInput(plan.monthlyIncome),
    grossMonthlyIncome: plan.grossMonthlyIncome === 0 ? '' : centsToInput(plan.grossMonthlyIncome),
    preTaxInvestments: plan.preTaxInvestments === 0 ? '' : centsToInput(plan.preTaxInvestments),
    fixedCostsMiscPercent: String(plan.fixedCostsMiscPercent),
  };
}

const sameFields = (a: PlanFormFields, b: PlanFormFields) =>
  (Object.keys(EMPTY_PLAN_FORM) as (keyof PlanFormFields)[]).every((key) => a[key] === b[key]);

/**
 * The details form for `plan`, which just loaded or changed underneath it (the other Mac's save, say): filled from
 * it while the form is empty or still shows what it was last filled with, else left as the user typed it. After a
 * save, pass the submitted fields as `lastFilled`: the form then shows the saved plan unless typed in meanwhile.
 */
export function nextFormFields(
  form: PlanFormFields | null,
  lastFilled: PlanFormFields | null,
  plan: Plan,
): { form: PlanFormFields; lastFilled: PlanFormFields | null } {
  if (form === null || (lastFilled !== null && sameFields(form, lastFilled))) {
    const filled = planFormFields(plan);
    return { form: filled, lastFilled: { ...filled } };
  }
  return { form, lastFilled };
}

const TOO_LONG = 'Keep the name to 255 characters or fewer.';

/** Returns an error message, or null when the name is fine. */
function nameError(name: string, requiredMessage: string): string | null {
  if (name === '') return requiredMessage;
  if ([...name].length > 255) return TOO_LONG;
  return null;
}

/** A required money amount with a $0.01 minimum; returns cents or an error. */
function requiredAmount(
  raw: string,
  messages: { required: string; numeric: string; min: string },
): { cents: number } | { error: string } {
  const s = sanitizeMoneyInput(raw);
  if (s === '') return { error: messages.required };
  if (!isNumeric(s)) return { error: messages.numeric };
  if (Number(s) < 0.01) return { error: messages.min };
  return { cents: dollarsToCents(s) };
}

/** An optional money amount (blank is 0) that cannot be negative. */
function optionalAmount(raw: string): { cents: number } | { error: string } {
  const s = sanitizeMoneyInput(raw);
  if (s === '') return { cents: 0 };
  if (!isNumeric(s)) return { error: 'Enter an amount, like 500.00.' };
  if (Number(s) < 0) return { error: "This can't be negative." };
  return { cents: dollarsToCents(s) };
}

export function validatePlanForm(f: PlanFormFields): Validated<PlanDetails, keyof PlanFormFields> {
  const errors: Partial<Record<keyof PlanFormFields, string>> = {};

  const name = f.name.trim();
  const nErr = nameError(name, 'Enter a name for the plan.');
  if (nErr) errors.name = nErr;

  const income = requiredAmount(f.monthlyIncome, {
    required: 'Enter your monthly take-home.',
    numeric: 'Enter an amount, like 5,000.00.',
    min: 'Take-home must be at least $0.01.',
  });
  if ('error' in income) errors.monthlyIncome = income.error;

  const gross = optionalAmount(f.grossMonthlyIncome);
  if ('error' in gross) errors.grossMonthlyIncome = gross.error;

  const preTax = optionalAmount(f.preTaxInvestments);
  if ('error' in preTax) errors.preTaxInvestments = preTax.error;

  const pct = f.fixedCostsMiscPercent.trim();
  let percent = 0;
  if (pct === '') errors.fixedCostsMiscPercent = 'Enter a percentage.';
  else if (!/^[+-]?\d+$/.test(pct)) errors.fixedCostsMiscPercent = 'Use a whole number.';
  else {
    percent = Number(pct);
    if (percent < 0 || percent > 30) errors.fixedCostsMiscPercent = 'Use a number from 0 to 30.';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    values: {
      name,
      monthlyIncome: (income as { cents: number }).cents,
      grossMonthlyIncome: (gross as { cents: number }).cents,
      preTaxInvestments: (preTax as { cents: number }).cents,
      fixedCostsMiscPercent: percent,
    },
  };
}

export function validateItem(f: ItemFields): Validated<{ name: string; amount: number }, keyof ItemFields> {
  const errors: Partial<Record<keyof ItemFields, string>> = {};

  const name = f.name.trim();
  const nErr = nameError(name, 'Enter a name.');
  if (nErr) errors.name = nErr;

  const amount = requiredAmount(f.amount, {
    required: 'Enter an amount.',
    numeric: 'Enter an amount, like 150.00.',
    min: 'Amount must be at least $0.01.',
  });
  if ('error' in amount) errors.amount = amount.error;

  if (Object.keys(errors).length > 0 || 'error' in amount) return { ok: false, errors };
  return { ok: true, values: { name, amount: amount.cents } };
}
