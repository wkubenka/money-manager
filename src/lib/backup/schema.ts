import { z } from 'zod';
import { isYmd } from '../format/dates';

export const OLD_BACKUP_MESSAGE =
  'This backup is from an older version of Astute Money. Export again from the latest version of the old app.';
export const BACKUP_MIGRATION = '2026_05_09_151103_add_emergency_fund_months_to_profiles_table';

const SPENDING_CATEGORIES = ['fixed_costs', 'investments', 'savings', 'guilt_free', 'ignored'] as const;
const ACCOUNT_CATEGORIES = ['assets', 'investments', 'savings', 'debt'] as const;

const text = z.string().max(255);
const cents = z.number().int().min(0);
const sortOrder = z.number().int().min(0);
const percent = z.number().int().min(0).max(100);
/** A real calendar date as YYYY-MM-DD, as the old importer's date_format:Y-m-d rule required. */
const ymd = z.string().refine(isYmd, 'must be a date as YYYY-MM-DD');
/** PHP's boolean rule accepts 1/0 as well as true/false. Stored as 0/1. */
const bool = z.union([z.boolean(), z.literal(0), z.literal(1)]).transform((v) => (v === true || v === 1 ? 1 : 0));
/** The old app exports Laravel decimal casts as strings such as "8.0". */
const numeric = z.union([
  z.number().refine(Number.isFinite, 'must be a number'),
  z
    .string()
    .trim()
    .min(1, 'must be a number')
    .transform(Number)
    .refine(Number.isFinite, 'must be a number'),
]);

export const BackupSchema = z.object({
  meta: z.object({
    app: z.literal('Astute Money'),
    format: z.literal(2),
    migration: z.literal(BACKUP_MIGRATION),
  }),
  profile: z.object({
    date_of_birth: ymd.nullable().optional(),
    retirement_age: z.number().int().min(1).nullable().optional(),
    expected_return: numeric.nullable().optional(),
    withdrawal_rate: numeric.nullable().optional(),
    emergency_fund_months: z.number().int().min(1).max(24),
  }),
  spending_plans: z.array(
    z.object({
      name: text,
      monthly_income: cents,
      gross_monthly_income: cents.optional(),
      pre_tax_investments: cents.optional(),
      is_current: bool.optional(),
      fixed_costs_misc_percent: percent.optional(),
      items: z.array(
        z.object({
          category: z.enum(SPENDING_CATEGORIES),
          name: text,
          amount: cents,
          sort_order: sortOrder,
        })
      ),
    })
  ),
  net_worth_accounts: z.array(
    z.object({
      category: z.enum(ACCOUNT_CATEGORIES),
      name: text,
      balance: z.number().int(),
      sort_order: sortOrder,
      is_emergency_fund: bool.optional(),
      minimum_payment: cents.nullable().optional(),
      interest_rate: numeric.pipe(z.number().min(0).max(100)).nullable().optional(),
    })
  ),
  rich_life_vision_categories: z.array(z.object({ name: text, sort_order: sortOrder })).optional(),
  rich_life_visions: z.array(z.object({ text, sort_order: sortOrder, category_name: text.nullable().optional() })),
  expense_accounts: z.array(
    z.object({
      name: text,
      expenses: z.array(
        z.object({
          merchant: text,
          amount: cents,
          category: z.enum(SPENDING_CATEGORIES).nullable().optional(),
          date: ymd,
          is_imported: bool.optional(),
          reference_number: text.nullable().optional(),
        })
      ),
    })
  ),
  windfall_plan: z.object({
    savings_percent: percent,
    investments_percent: percent,
    guilt_free_percent: percent,
    debt_percent: percent,
  }),
  debt_scenarios: z.array(
    z.object({
      name: text,
      strategy: z.enum(['avalanche', 'snowball']),
      extra_payment_cents: cents,
      lump_sum_cents: cents,
      lump_sum_month: z.number().int().min(1),
      sort_order: sortOrder,
    })
  ),
});

export type Backup = z.output<typeof BackupSchema>;

export type BackupValidation = { ok: true; backup: Backup } | { ok: false; errors: string[] };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function validateBackup(data: unknown): BackupValidation {
  const meta = isRecord(data) ? data.meta : undefined;
  if (!isRecord(meta)) return { ok: false, errors: ['meta: is required.'] };
  if (meta.app !== 'Astute Money') return { ok: false, errors: ['meta.app: this is not an Astute Money backup.'] };
  // An old backup gets this one message, not a pile of field errors.
  if (meta.format !== 2 || meta.migration !== BACKUP_MIGRATION) return { ok: false, errors: [OLD_BACKUP_MESSAGE] };

  const result = BackupSchema.safeParse(data);
  if (result.success) return { ok: true, backup: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((i) => {
      const where = i.path.map(String).join('.');
      return where ? `${where}: ${i.message}` : i.message;
    }),
  };
}
