# Old Laravel app: Spending Plans behavioral reference (commit 1085625)

Source files read: app/Models/SpendingPlan.php, SpendingPlanItem.php, app/Enums/SpendingCategory.php, app/Actions/CopySpendingPlan.php, app/helpers.php, resources/views/pages/spending-plans/{dashboard,create,edit}, routes/spending-plans.php, migrations, factories, 6 test files + tests/Unit/HelpersTest.php, plus consumers (main dashboard, net worth, debt payoff, DataImporter).

There is NO "show" page. Routes (verbatim):

```php
Route::redirect('spending-plans', 'spending-plans/dashboard');
Route::livewire('spending-plans/dashboard', 'pages::spending-plans.dashboard')->name('spending-plans.dashboard');
Route::livewire('spending-plans/create', 'pages::spending-plans.create')->name('spending-plans.create');
Route::livewire('spending-plans/{spendingPlan}/edit', 'pages::spending-plans.edit')->name('spending-plans.edit');
```
The dashboard (spending-plans.dashboard) is the list + read-only detail view of the selected plan (tabs per plan). Edit is a separate page. Test names that say "from the show page" actually call the dashboard `copyPlan`. Sidebar entry: group heading "Plan", item label "Spending Plans", icon `queue-list`, href spending-plans.dashboard, highlighted for any `spending-plans.*` route.

---------------------------------------------------------------------------
## 1. DATA MODEL
---------------------------------------------------------------------------

### Columns (net result of migrations; user_id was dropped by 2026_03_08_162930_remove_auth_and_user_scoping)

**spending_plans**
| column | type | null | default | origin |
|---|---|---|---|---|
| id | bigint autoinc PK | no | | create |
| name | string (varchar 255) | no | none | create |
| monthly_income | unsignedInteger (cents) = TAKE-HOME | no | none | create |
| gross_monthly_income | unsignedInteger (cents) | no | 0 | 2026_02_06_000003 |
| pre_tax_investments | unsignedInteger (cents) | no | 0 | 2026_02_06_000003 |
| is_current | boolean | no | false | 2026_02_07_051454 |
| fixed_costs_misc_percent | unsignedTinyInteger | no | 15 | 2026_02_07_202434 |
| created_at, updated_at | timestamps | yes | | |
(user_id existed with FK cascade + index; dropped later.)

**spending_plan_items**
| column | type | null | default |
|---|---|---|---|
| id | bigint PK | no | |
| spending_plan_id | FK -> spending_plans, cascadeOnDelete, indexed | no | |
| category | string (stores enum value) | no | none |
| name | string (255) | no | none |
| amount | unsignedInteger (cents) | no | none |
| sort_order | unsignedSmallInteger | no | 0 |
| created_at, updated_at | | yes | |

Note: no unique constraints; no DB-level enforcement of single `is_current`; amounts are unsigned in DB (but SQLite does not enforce).

### SpendingPlan.php (verbatim, full file)

```php
<?php

namespace App\Models;

use App\Enums\SpendingCategory;
use Database\Factories\SpendingPlanFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SpendingPlan extends Model
{
    /** @use HasFactory<SpendingPlanFactory> */
    use HasFactory;

    public const MAX_PER_USER = 6;

    public const MAX_ITEMS_PER_CATEGORY = 15;

    /** @var array<string, list<string>> */
    public const DEFAULT_ITEMS = [
        'fixed_costs' => [
            'Rent / Mortgage',
            'Utilities (gas, water, electric, internet, cable, etc.)',
            'Insurance (medical, auto, home / renters, etc.)',
            'Car Payment / Transportation',
            'Debt Payments',
            'Groceries',
            'Clothes',
            'Phone',
            'Subscriptions (Netflix, gym membership, meal services, Amazon, etc.)',
        ],
        'investments' => [
            'Post-Tax Retirement Savings',
            'Stocks',
        ],
        'savings' => [
            'Emergency Fund',
            'Vacations',
            'Gifts',
        ],
    ];

    protected $fillable = [
        'name',
        'monthly_income',
        'gross_monthly_income',
        'pre_tax_investments',
        'is_current',
        'fixed_costs_misc_percent',
    ];

    /**
     * Mark this plan as the only plan if no other plans exist.
     */
    public function markCurrentIfOnly(): void
    {
        if (! $this->is_current && static::query()->count() === 1) {
            $this->update(['is_current' => true]);
        }
    }

    /**
     * After deleting a plan, ensure there is still a current plan.
     */
    public static function ensureCurrentPlan(): void
    {
        if (static::where('is_current', true)->exists()) {
            return;
        }

        static::oldest()->first()?->update(['is_current' => true]);
    }

    protected function casts(): array
    {
        return [
            'monthly_income' => 'integer',
            'gross_monthly_income' => 'integer',
            'pre_tax_investments' => 'integer',
            'is_current' => 'boolean',
            'fixed_costs_misc_percent' => 'integer',
        ];
    }

    public function items(): HasMany
    {
        return $this->hasMany(SpendingPlanItem::class)->orderBy('sort_order');
    }

    /**
     * Get the miscellaneous buffer for Fixed Costs (15% of fixed cost items).
     */
    public function fixedCostsMiscellaneous(): int
    {
        if ($this->fixed_costs_misc_percent === 0) {
            return 0;
        }

        $itemsTotal = (int) $this->items->where('category', SpendingCategory::FixedCosts)->sum('amount');

        return (int) round($itemsTotal * $this->fixed_costs_misc_percent / 100);
    }

    /**
     * Get the total amount for a given category in cents.
     * Fixed Costs includes a miscellaneous buffer.
     * Guilt-Free is auto-calculated as the remainder after the other three categories.
     */
    public function categoryTotal(SpendingCategory $category): int
    {
        if ($category === SpendingCategory::GuiltFree) {
            return $this->monthly_income - $this->plannedTotal();
        }

        $itemsTotal = (int) $this->items->where('category', $category)->sum('amount');

        if ($category === SpendingCategory::FixedCosts) {
            return $itemsTotal + $this->fixedCostsMiscellaneous();
        }

        return $itemsTotal;
    }

    /**
     * Get the percentage of income for a given category.
     */
    public function categoryPercent(SpendingCategory $category): float
    {
        if ($this->monthly_income === 0) {
            return 0;
        }

        return round(($this->categoryTotal($category) / $this->monthly_income) * 100, 1);
    }

    /**
     * Get the total of all planned items (Fixed Costs + Investments + Savings) in cents.
     */
    public function plannedTotal(): int
    {
        return (int) $this->items->sum('amount') + $this->fixedCostsMiscellaneous();
    }
}
```

### SpendingPlanItem.php (verbatim, relevant parts)

```php
protected $fillable = ['spending_plan_id','category','name','amount','sort_order'];

protected function casts(): array
{
    return [
        'category' => SpendingCategory::class,
        'amount' => 'integer',
        'sort_order' => 'integer',
    ];
}

public function spendingPlan(): BelongsTo { return $this->belongsTo(SpendingPlan::class); }
```

### Other model facts
- Relationships: SpendingPlan hasMany items (ALWAYS ordered `orderBy('sort_order')` only, no tiebreak); Item belongsTo SpendingPlan.
- No model events / observers / global scopes / local scopes. Only `oldest()` (Eloquent built-in: ORDER BY created_at ASC, no tiebreak) is used.
- `items->where('category', SpendingCategory::X)` compares enum instances (loose ==) on the already-loaded collection, preserving sort_order order.
- Invariant logic: `markCurrentIfOnly()` (called after create) and `ensureCurrentPlan()` (called after delete in dashboard and at end of DataImporter) - verbatim above. Single-current is enforced only in `markAsCurrent` (unset all then set one). Nothing prevents zero or multiple current in DB (test "only one plan can be current" starts with TWO current plans and `markAsCurrent` heals to one).
- Limits: MAX_PER_USER = 6 plans total; MAX_ITEMS_PER_CATEGORY = 15.
- Factory defaults (for tests): plan name random of ['Current Plan','Dream Plan','If I Move Cities','After Raise']; monthly_income rand 300000..1000000; gross 400000..1500000; pre_tax 20000..200000; fixed_costs_misc_percent rand 0..30; `is_current` not set -> DB default false; `->current()` state sets is_current true. Item factory: category random of 4 spendingCases, name random, amount rand 5000..200000, sort_order 0.

### Backup importer (DataImporter) rules for spending plans (for the backup import in new app)
```
'spending_plans' => 'present|array',
'spending_plans.*.name' => 'required|string|max:255',
'spending_plans.*.monthly_income' => 'required|integer|min:0',
'spending_plans.*.gross_monthly_income' => 'sometimes|integer|min:0',
'spending_plans.*.pre_tax_investments' => 'sometimes|integer|min:0',
'spending_plans.*.is_current' => 'sometimes|boolean',
'spending_plans.*.fixed_costs_misc_percent' => 'sometimes|integer|min:0|max:100',   // NB max 100 here vs 30 in UI
'spending_plans.*.items' => 'present|array',
'spending_plans.*.items.*.category' => ['required', Rule::in(all 5 SpendingCategory values incl. ignored and guilt_free)],
'spending_plans.*.items.*.name' => 'required|string|max:255',
'spending_plans.*.items.*.amount' => 'required|integer|min:0',
'spending_plans.*.items.*.sort_order' => 'required|integer|min:0',
```
Import does `SpendingPlan::create($planData)` + `$plan->items()->create($itemData)` then `SpendingPlan::ensureCurrentPlan()` at the end (line ~165).

---------------------------------------------------------------------------
## 2. SpendingCategory ENUM (verbatim)
---------------------------------------------------------------------------

```php
enum SpendingCategory: string
{
    case FixedCosts = 'fixed_costs';
    case Investments = 'investments';
    case Savings = 'savings';
    case GuiltFree = 'guilt_free';
    case Ignored = 'ignored';

    public static function spendingCases(): array   // the 4 plan categories, in this order
    {
        return [self::FixedCosts, self::Investments, self::Savings, self::GuiltFree];
    }

    public function label(): string
    {
        return match ($this) {
            self::FixedCosts => 'Fixed Costs',
            self::Investments => 'Investments',
            self::Savings => 'Savings',
            self::GuiltFree => 'Guilt-Free',
            self::Ignored => 'Ignored',
        };
    }

    public function idealRange(): ?array
    {
        return match ($this) {
            self::FixedCosts => [50, 60],
            self::Investments => [10, 10],
            self::Savings => [5, 10],
            self::GuiltFree => [20, 35],
            self::Ignored => null,
        };
    }

    public function color(): string   // Tailwind bar class
    {
        return match ($this) {
            self::FixedCosts => 'bg-blue-500',
            self::Investments => 'bg-emerald-500',
            self::Savings => 'bg-cyan-500',
            self::GuiltFree => 'bg-purple-500',
            self::Ignored => 'bg-zinc-400',
        };
    }

    public function badgeColor(): string   // Flux badge color
    {
        return match ($this) {
            self::FixedCosts => 'blue',
            self::Investments => 'emerald',
            self::Savings => 'cyan',
            self::GuiltFree => 'purple',
            self::Ignored => 'zinc',
        };
    }

    public function vaultColor(): string   // hex used on the Spending pages
    {
        return match ($this) {
            self::FixedCosts => '#6da6d8',  // blue
            self::Investments => '#4ebb78', // sage
            self::Savings => '#c8a96e',     // warm
            self::GuiltFree => '#c084fc',   // purple
            self::Ignored => '#9aad9e',
        };
    }

    public function idealLabel(): string   // NOTE: en dash U+2013
    {
        return match ($this) {
            self::FixedCosts => '50–60%',
            self::Investments => '10%',
            self::Savings => '5–10%',
            self::GuiltFree => '20–35%',
            self::Ignored => '',
        };
    }

    /**
     * Get whether the actual percentage is acceptable.
     * For Fixed Costs, under the max is good (lower is better).
     * For Investments/Savings, exceeding the ideal is good when guilt-free is healthy.
     * For other categories, must be within the ideal range.
     */
    public function isWithinIdeal(float $actualPercent, bool $guiltFreeIsHealthy = false): bool
    {
        $range = $this->idealRange();

        if ($range === null) {
            return false;
        }

        [$min, $max] = $range;

        if ($this === self::FixedCosts) {
            return $actualPercent <= $max;
        }

        if ($guiltFreeIsHealthy && ($this === self::Investments || $this === self::Savings)) {
            return $actualPercent >= $min;
        }

        return $actualPercent >= $min && $actualPercent <= $max;
    }
}
```

Summary table
| case | value | label | min | max | idealLabel | vaultColor |
|---|---|---|---|---|---|---|
| FixedCosts | fixed_costs | Fixed Costs | 50 | 60 | 50–60% | #6da6d8 |
| Investments | investments | Investments | 10 | 10 | 10% | #4ebb78 |
| Savings | savings | Savings | 5 | 10 | 5–10% | #c8a96e |
| GuiltFree | guilt_free | Guilt-Free | 20 | 35 | 20–35% | #c084fc |
| Ignored | ignored | Ignored | null | null | '' | #9aad9e |

isWithinIdeal logic (bounds are INCLUSIVE everywhere):
- Ignored -> always false.
- FixedCosts -> `pct <= 60` (no lower bound; 40 is fine, 65 is not; negative is fine).
- Investments/Savings when `guiltFreeIsHealthy` true -> `pct >= min` (no upper bound).
- Otherwise (Investments, Savings with flag false; GuiltFree always): `min <= pct <= max`.
- `guiltFreeIsHealthy` is computed by callers as `GuiltFree->isWithinIdeal($gfPercent)` i.e. GF percent in [20, 35] inclusive (flag defaults to false and is ignored for GuiltFree itself). On the dashboard/edit pages the GF badge itself calls isWithinIdeal($percent) / ($percent,$gfHealthy) - same result.
- The percent passed in is the 1-decimal-rounded value from `categoryPercent`, so Investments 9.96 -> 10.0 -> passes [10,10].

---------------------------------------------------------------------------
## 3. CALCULATIONS (all in cents; PHP code in section 1)
---------------------------------------------------------------------------

Formulas (one line each):
- `itemsTotal(cat)` = (int) sum of `amount` of items whose category == cat (all cats incl. guilt_free/ignored items if present).
- `fixedCostsMiscellaneous()` = 0 if `fixed_costs_misc_percent === 0`, else `(int) round(fixedCostsItemsTotal * fixed_costs_misc_percent / 100)` (PHP `round`: half AWAY from zero, applied to a float; the multiplication is done before division, so e.g. 150000*15/100 = 22500.0; 12345*15/100=1851.75 -> 1852; X.5 rounds up).
- `categoryTotal(FixedCosts)` = fixedCostsItemsTotal + fixedCostsMiscellaneous().
- `categoryTotal(Investments|Savings|Ignored)` = plain item sum for that category.
- `plannedTotal()` = (int) sum of amount of ALL items (every category, not just the three planned ones) + fixedCostsMiscellaneous().
- `categoryTotal(GuiltFree)` = monthly_income - plannedTotal()   (CAN BE NEGATIVE; GuiltFree items, if any exist, are not summed for the GF total but ARE subtracted via plannedTotal).
- `categoryPercent(cat)` = 0 if monthly_income === 0, else `round(categoryTotal(cat) / monthly_income * 100, 1)` (PHP round, half away from zero, 1 decimal; float).  BASE = `monthly_income` which is TAKE-HOME (net) income. NEVER gross.
- Misc buffer is applied only to fixed costs and is included in Fixed Costs total and percent, and (through plannedTotal) reduces GF.
- Pre-tax investments and gross income are NOT used in any plan math; they're stored, displayed (dashboard header cards: GROSS / PRE-TAX INVEST only when non-zero) and used by other pages only: Dashboard "Retirement" monthly contribution = `categoryTotal(Investments) + (pre_tax_investments ?? 0)`; Net Worth page uses same sum (net-worth ⚡index line 77-79).
- Display rounding: all money on the spending pages uses `format_cents($cents)` with decimals=0 => whole dollars, rounded half-away-from-zero (e.g. $12.50 shows "$13"). Percent displays as PHP float-to-string: `57.5` -> "57.5", `50.0` -> "50", `22.5` -> "22.5" (no trailing ".0"). Negative percent shows like "-12.5%".
- Progress bar width: `min(max(percent, 0), 100)` %.
- GF/any negative total display: `{{ $total < 0 ? '−' : '' }}${{ format_cents(abs($total)) }}` with U+2212 minus sign and red color (`--color-vault-red`). Dashboard only shows the red/minus treatment for GF-type totals through this generic expression for all four categories (any total < 0, which in practice is only GF).

### Consumers of SpendingPlan elsewhere (WHAT they use only)
- Main dashboard (resources/views/pages/⚡dashboard.blade.php): `SpendingPlan::where('is_current', true)->first()?->load('items')`; `->name`, `->monthly_income`, `->categoryTotal(cat)` and `->categoryPercent(cat)` for all four spendingCases, `SpendingCategory::GuiltFree->isWithinIdeal($gfPercent)` -> `$gfHealthy`, `$category->isWithinIdeal($planPercent, $gfHealthy)`, links to spending-plans.edit / .dashboard / .create, `SpendingPlan::exists()`.
- Emergency-fund runway (main dashboard "Critical Numbers"): `monthlyFixedCosts = plan->categoryTotal(FixedCosts)` (INCLUDES misc buffer); `monthsRunway = monthlyFixedCosts > 0 ? efBalance / monthlyFixedCosts : null`.
- Retirement projection: `plan->categoryTotal(Investments) + (plan->pre_tax_investments ?? 0)`.
- Main dashboard debt calc: current plan's item where `category === FixedCosts && name === 'Debt Payments'` -> `->amount` (default item name 'Debt Payments' is therefore load-bearing; if amount <= 0 -> needs_plan_item).
- Debt Payoff page: same `Debt Payments` item lookup on the current plan (`hasSpendingPlanSource`).
- Net Worth page: `categoryTotal(Investments) + pre_tax_investments`.
- Expenses page uses SpendingCategory (incl. Ignored, `spendingCases()`), not SpendingPlan.
- DataExporter exports `SpendingPlan::with('items')`; DataImporter described above.

### Windfall plan (embedded on the spending-plans dashboard page; separate table `windfall_plan`)
Not part of SpendingPlan, but rendered on the page (partial `partials.windfall-plan`). Single-row model `WindfallPlan::instance()` = `firstOrCreate([], [savings_percent=>30, investments_percent=>50, guilt_free_percent=>10, debt_percent=>10])`. Panel title eyebrow "Windfall Plan", heading "How to split unexpected income", four tiles (Savings #c8a96e, Investments #4ebb78, Guilt-Free #c084fc, Debt #6da6d8), edit icon button (aria-label "Edit windfall plan") toggles `windfallEditing`; in edit mode number inputs 0-100 (`wire:model.live`), live message `✓ Splits add up to 100%` or `Total: N% — must equal 100%`, Save (disabled unless total==100) / Cancel; footer italic `Applied to bonuses, tax refunds, gifts & other windfalls`. Save validation: each `['required','integer','min:0','max:100']`; total !== 100 -> error on windfallSavings `Splits must add up to 100%.`. Cancel resets from DB. Only shown when a plan exists (it is inside `@if ($currentPlan)`).

---------------------------------------------------------------------------
## 4. HELPERS (app/helpers.php, verbatim)
---------------------------------------------------------------------------

```php
if (! function_exists('format_cents')) {
    /**
     * Format a cents value as a dollar string (without the $ sign).
     */
    function format_cents(int $cents, int $decimals = 0): string
    {
        return number_format($cents / 100, $decimals);
    }
}

if (! function_exists('sanitize_money_input')) {
    /**
     * Strip common formatting characters from a monetary input string.
     */
    function sanitize_money_input(string $value): string
    {
        return str_replace([',', '$', ' '], '', $value);
    }
}
```
These are the ONLY two helpers. There is no percent helper. `number_format` defaults: "." decimal point, "," thousands separator, rounds half away from zero, PHP >= 8.0 never returns "-0".

format_cents examples (certain from HelpersTest unless marked derived):
| input | output |
|---|---|
| (0) | "0" |
| (50000) | "500" |
| (1234500) | "12,345" |
| (12345, 2) | "123.45" |
| (9999, 1) | "100.0" |
| (1, 2) | "0.01" |
| (-50000) | "-500" |
| (100000000) | "1,000,000" |
| (150) derived | "2" (1.5 rounds away from zero) |
| (149) derived | "1" |
| (50) derived | "1" |
| (49) derived | "0" |
| (-150) derived | "-2" |
| (1234567, 2) derived | "12,345.67" |
| (450000) (dashboard test) | "4,500" (rendered "$4,500") |
| (15000) | "150" |

sanitize_money_input (strips only `,` `$` and ASCII space; nothing else, no trim of tabs, no handling of parentheses/negatives/other currency):
| input | output |
|---|---|
| '$100' | '100' |
| '1,000' | '1000' |
| '1 000' | '1000' |
| '$1,234,567.89' | '1234567.89' |
| '100.50' | '100.50' |
| '' | '' |
| '500' | '500' |
| '-1000.00' derived | '-1000.00' (then fails min rule) |
| '5,000.00' derived | '5000.00' |

Dollars-to-cents everywhere: `(int) round($validatedNumericString * 100)` (PHP float multiply then round half-away). Optional fields: `(int) round(((float) $validated['x']) * 100)` where null/'' -> 0.
Cents-to-input-string on edit page: `(string) ($cents / 100)` (float -> shortest string: 500000 -> "5000", 150050 -> "1500.5", 150005 -> "1500.05"); gross/pre-tax: if 0 -> '' (empty) else same.

---------------------------------------------------------------------------
## 5. CopySpendingPlan (verbatim)
---------------------------------------------------------------------------

```php
class CopySpendingPlan
{
    public function __invoke(SpendingPlan $plan): SpendingPlan
    {
        abort_if(SpendingPlan::count() >= SpendingPlan::MAX_PER_USER, 422);

        $copy = SpendingPlan::create([
            'name' => "Copy of {$plan->name}",
            'monthly_income' => $plan->monthly_income,
            'gross_monthly_income' => $plan->gross_monthly_income,
            'pre_tax_investments' => $plan->pre_tax_investments,
            'fixed_costs_misc_percent' => $plan->fixed_costs_misc_percent,
            'is_current' => false,
        ]);

        foreach ($plan->items as $item) {
            $copy->items()->create([
                'category' => $item->category,
                'name' => $item->name,
                'amount' => $item->amount,
                'sort_order' => $item->sort_order,
            ]);
        }

        return $copy;
    }
}
```
- Name = `"Copy of " + original name` (repeated copies produce "Copy of Copy of X"; no truncation to 255, no uniqueness).
- is_current = false always. sort_order of each item preserved verbatim (so is category and name/amount). Plan has no sort_order column. Copy's created_at is now, so in `oldest()` ordering it appears LAST among tabs.
- 6-plan limit enforced (422 abort -> no copy created).
- Dashboard `copyPlan` then `redirect(route('spending-plans.edit', $copy), navigate: true)`.

---------------------------------------------------------------------------
## 6. PAGES
---------------------------------------------------------------------------

Shared: `<x-page-heading eyebrow title subtitle />` component; layout is "Vault" dark theme. Terminology: the plan page copy uses "plan"/"Plan" throughout; there is no use of "budget" in the spending-plan UI copy (only a test fixture plan named 'Budget Plan').

### 6A. Dashboard / list: `spending-plans.dashboard` (resources/views/pages/spending-plans/⚡dashboard.blade.php)

State: `?int $activePlanId`, `bool $confirmingNewPlan`, `bool $confirmingDelete`, plus windfall state. Computed: `plans` = `SpendingPlan::query()->oldest()->with('items')->get()`; `activePlan` = plans.firstWhere(id == activePlanId) ?? plans.firstWhere(is_current) ?? plans.first().

Methods (verbatim):
```php
public function mount(): void
{
    $current = SpendingPlan::where('is_current', true)->first();
    $this->activePlanId = $current?->id ?? SpendingPlan::oldest()->first()?->id;
    // + windfall load
}

public function selectPlan(int $planId): void { $this->activePlanId = $planId; }

public function copyPlan(int $planId): void
{
    $plan = SpendingPlan::findOrFail($planId);
    $copy = app(CopySpendingPlan::class)($plan);
    $this->redirect(route('spending-plans.edit', $copy), navigate: true);
}

public function markAsCurrent(int $planId): void
{
    $plan = SpendingPlan::findOrFail($planId);
    SpendingPlan::where('is_current', true)->update(['is_current' => false]);
    $plan->update(['is_current' => true]);
    unset($this->plans, $this->activePlan);
}

public function deletePlan(): void
{
    abort_if(SpendingPlan::count() <= 1, 422);

    $plan = SpendingPlan::findOrFail($this->activePlanId);
    $plan->delete();
    SpendingPlan::ensureCurrentPlan();

    $this->confirmingDelete = false;
    $this->activePlanId = SpendingPlan::where('is_current', true)->first()?->id
        ?? SpendingPlan::oldest()->first()?->id;

    unset($this->plans, $this->activePlan);
}
```
Behavior notes: delete operates on the ACTIVE (selected tab) plan, not a passed id; deleting cascades items (FK); afterwards selected tab becomes the current plan (or oldest). `ensureCurrentPlan` promotes the OLDEST remaining plan only if none is current. Stays on the page (no redirect). Make-current does not alter selection. `selectPlan` is just a tab switch (no persistence).

What the user sees (exact strings):
- Header: eyebrow "Spending Plans", title "Conscious Spending", subtitle "Allocate your take-home across four buckets".
- Header buttons (right): `flux:button` "Edit plan" (icon pencil-square, link to edit of the ACTIVE plan; only if a plan exists). "New plan" (variant primary, icon plus): if plans exist -> opens confirmingNewPlan modal; if none -> link to create. "New plan" is hidden entirely when plans.count() >= 6 (`$atLimit`).
- Empty state (no plans): icon banknotes, "No spending plans yet", "Create your first conscious spending plan to start allocating your income.", button "Create your first plan" (-> create route).
- Plan switcher tabs (one button per plan, oldest first): plan name; badge "Current" if is_current; `"{n} item(s)"` using `count($plan->items)` + `Str::plural('item', n)` (so "0 items", "1 item", "2 items"; counts ALL items incl. any non-planned categories); then `${format_cents(monthly_income)}/mo`. Active tab highlighted.
- Active plan card: plan name; badge "Current" or (if not current) badge "Draft"; stat blocks: "TAKE-HOME" `$X/mo` (always); "GROSS" `$X/mo` only if gross_monthly_income truthy (non-zero); "PRE-TAX INVEST" `$X/mo` only if pre_tax_investments truthy. Buttons: "Make current" (size sm, primary; only when not current; -> markAsCurrent(id)); trash icon button (ghost, aria-label "Delete plan"; only when plans.count() > 1; sets confirmingDelete = true).
- Category breakdown: four cards in order Fixed Costs, Investments, Savings, Guilt-Free. Each: colored dot (vaultColor), label, percent badge `"{percent}%"` (accent color if `isWithinIdeal($percent, $gfHealthy)` else warm/amber), `"ideal: {idealLabel}"` (e.g. "ideal: 50–60%"), total on right (see formatting above), 4px progress bar (width min(max(percent,0),100)%), then item rows (name left, `$format_cents(amount)` right) for items of that category in sort_order with divider lines; then for Fixed Costs only when `fixed_costs_misc_percent > 0`: italic row `Miscellaneous buffer ({pct}%)` with `$format_cents(fixedCostsMiscellaneous())`; for Guilt-Free: italic note `Automatically calculated — what's left after fixed costs, investments, and savings` (em dash). `$gfPercent = categoryPercent(GuiltFree)`, `$gfHealthy = GuiltFree->isWithinIdeal($gfPercent)`.
- Windfall panel below (see section 3).
- Delete modal (`flux:modal wire:model="confirmingDelete"`, rendered when an active plan exists): heading `Delete {name}?`, subheading "This will permanently delete this spending plan and all of its items. This action cannot be undone."; buttons "Cancel" (ghost, modal.close) and "Delete plan" (danger, `wire:click="deletePlan"`).
- New plan modal (`confirmingNewPlan`, rendered only if active plan and not at limit): heading `Start with {name}?`, subheading "Copy this plan as a starting point, or start with a blank plan."; buttons "Cancel", "Start blank" (link to create), `Copy {name}` (primary, -> copyPlan(activePlan id)).

Flux components: flux:button (primary/ghost/danger, size sm, icon), flux:icon, flux:modal (+ flux:modal.close), flux:heading, flux:subheading; tabs are plain `<button>` elements.

### 6B. Create: `spending-plans.create`
State (all strings): `name=''`, `monthly_income=''`, `gross_monthly_income=''`, `pre_tax_investments=''`, `fixed_costs_misc_percent='15'`, `bool includeDefaults = true`.

```php
public function createPlan(): void
{
    abort_if(SpendingPlan::count() >= SpendingPlan::MAX_PER_USER, 422);

    $this->monthly_income = sanitize_money_input($this->monthly_income);
    $this->gross_monthly_income = sanitize_money_input($this->gross_monthly_income);
    $this->pre_tax_investments = sanitize_money_input($this->pre_tax_investments);

    $validated = $this->validate([
        'name' => ['required', 'string', 'max:255'],
        'monthly_income' => ['required', 'numeric', 'min:0.01'],
        'gross_monthly_income' => ['nullable', 'numeric', 'min:0'],
        'pre_tax_investments' => ['nullable', 'numeric', 'min:0'],
        'fixed_costs_misc_percent' => ['required', 'integer', 'min:0', 'max:30'],
    ]);

    $plan = SpendingPlan::create([
        'name' => $validated['name'],
        'monthly_income' => (int) round($validated['monthly_income'] * 100),
        'gross_monthly_income' => (int) round(((float) $validated['gross_monthly_income']) * 100),
        'pre_tax_investments' => (int) round(((float) $validated['pre_tax_investments']) * 100),
        'fixed_costs_misc_percent' => (int) $validated['fixed_costs_misc_percent'],
    ]);

    if ($this->includeDefaults) {
        $sortOrder = 0;

        foreach (SpendingPlan::DEFAULT_ITEMS as $categoryValue => $items) {
            foreach ($items as $itemName) {
                $plan->items()->create([
                    'category' => SpendingCategory::from($categoryValue),
                    'name' => $itemName,
                    'amount' => 0,
                    'sort_order' => $sortOrder++,
                ]);
            }
        }
    }

    $plan->markCurrentIfOnly();

    $this->redirect(route('spending-plans.edit', $plan), navigate: true);
}
```
- Order of operations: 6-plan limit check (422, no validation) -> sanitize -> validate -> create -> optional default items -> markCurrentIfOnly (first plan only becomes current, i.e. count()==1) -> redirect to the EDIT page of the new plan.
- Default items: 14 items (9 fixed_costs, 2 investments, 3 savings), amount 0, sort_order is a single GLOBAL counter 0..13 across categories (not per category), names exactly as in DEFAULT_ITEMS above.
- Default plan values: misc percent 15; gross/pre-tax default to 0 when blank.
- Validation messages are Laravel defaults (no custom messages/lang overrides in the repo): attribute names derive from the property name with underscores -> spaces, e.g. "The name field is required.", "The monthly income field is required.", "The monthly income field must be at least 0.01.", "The monthly income field must be a number.", "The gross monthly income field must be at least 0.", "The fixed costs misc percent field must not be greater than 30.", "The fixed costs misc percent field must be an integer.", "The name field must not be greater than 255 characters." (messages are Laravel 12 stock wording; not verifiable from repo, no lang dir).  Errors render under the field via flux:input. Test assertions only check rule keys (`required`, `min`, `max`).

What the user sees:
- Link "← Back to plans" (-> dashboard). `x-page-heading` eyebrow "New Plan", title "Start a fresh plan", subtitle "Set your take-home and we'll do the math".
- Form fields (flux:input; 2-col grid for the lower four):
  - "Plan name" (placeholder "e.g. Current Plan", required, autofocus)
  - "Monthly take-home" ($ prefix, placeholder "5,000.00", inputmode decimal, required)
  - "Gross monthly income" (description "Total income before taxes and deductions.", placeholder "7,000.00", $ prefix)
  - "Pre-tax investments" (description "401(k), HSA, and other pre-tax contributions.", placeholder "500.00", $ prefix)
  - "Fixed costs buffer" (description "Percentage added for unexpected expenses.", type number step 1 min 0 max 30, required, % suffix)
  - flux:checkbox (inline field) label "Include common expense line items" (checked by default)
- Buttons: "Create plan" (primary, submit via form wire:submit) and "Cancel" (ghost link to dashboard). Save trigger: form submit (button or Enter).

### 6C. Edit: `spending-plans.edit` (route model binding {spendingPlan})
State: `SpendingPlan $spendingPlan`; strings `name, monthly_income, gross_monthly_income, pre_tax_investments, fixed_costs_misc_percent`; `array $newItemNames`, `array $newItemAmounts` (keyed by category value); `?int $editingItemId`, `$editingItemName`, `$editingItemAmount`; `?int $confirmingDeleteItemId`.

```php
public function mount(SpendingPlan $spendingPlan): void
{
    $this->spendingPlan = $spendingPlan;
    $this->name = $spendingPlan->name;
    $this->monthly_income = (string) ($spendingPlan->monthly_income / 100);
    $this->gross_monthly_income = $spendingPlan->gross_monthly_income ? (string) ($spendingPlan->gross_monthly_income / 100) : '';
    $this->pre_tax_investments = $spendingPlan->pre_tax_investments ? (string) ($spendingPlan->pre_tax_investments / 100) : '';
    $this->fixed_costs_misc_percent = (string) $spendingPlan->fixed_costs_misc_percent;
}

#[Computed] public function plan(): SpendingPlan { return $this->spendingPlan->load('items'); }

#[Computed] public function plannedCategories(): array   // FixedCosts, Investments, Savings (only these accept manual items)

public function updatePlan(): void
{
    $this->monthly_income = sanitize_money_input($this->monthly_income);
    $this->gross_monthly_income = sanitize_money_input($this->gross_monthly_income);
    $this->pre_tax_investments = sanitize_money_input($this->pre_tax_investments);

    $validated = $this->validate([
        'name' => ['required', 'string', 'max:255'],
        'monthly_income' => ['required', 'numeric', 'min:0.01'],
        'gross_monthly_income' => ['nullable', 'numeric', 'min:0'],
        'pre_tax_investments' => ['nullable', 'numeric', 'min:0'],
        'fixed_costs_misc_percent' => ['required', 'integer', 'min:0', 'max:30'],
    ]);

    $this->spendingPlan->update([
        'name' => $validated['name'],
        'monthly_income' => (int) round($validated['monthly_income'] * 100),
        'gross_monthly_income' => (int) round(((float) $validated['gross_monthly_income']) * 100),
        'pre_tax_investments' => (int) round(((float) $validated['pre_tax_investments']) * 100),
        'fixed_costs_misc_percent' => (int) $validated['fixed_costs_misc_percent'],
    ]);

    unset($this->plan);
    $this->dispatch('plan-updated');
}

public function addItem(string $category): void
{
    $this->newItemAmounts[$category] = sanitize_money_input($this->newItemAmounts[$category] ?? '');

    $this->validate([
        "newItemNames.{$category}" => ['required', 'string', 'max:255'],
        "newItemAmounts.{$category}" => ['required', 'numeric', 'min:0.01'],
    ], [], [
        "newItemNames.{$category}" => 'item name',
        "newItemAmounts.{$category}" => 'item amount',
    ]);

    abort_unless(in_array($category, array_column(SpendingCategory::cases(), 'value')), 422);
    abort_if($category === SpendingCategory::GuiltFree->value, 422);
    abort_if($this->spendingPlan->items()->where('category', $category)->count() >= SpendingPlan::MAX_ITEMS_PER_CATEGORY, 422);

    $maxSortOrder = $this->spendingPlan->items()
        ->where('category', $category)
        ->max('sort_order') ?? -1;

    $this->spendingPlan->items()->create([
        'category' => $category,
        'name' => $this->newItemNames[$category],
        'amount' => (int) round($this->newItemAmounts[$category] * 100),
        'sort_order' => $maxSortOrder + 1,
    ]);

    $this->newItemNames[$category] = '';
    $this->newItemAmounts[$category] = '';
    $this->spendingPlan->unsetRelation('items');
    unset($this->plan);

    $this->js("document.getElementById('new-item-name-{$category}')?.focus()");
}

public function editItem(int $itemId): void
{
    $item = SpendingPlanItem::findOrFail($itemId);

    $this->editingItemId = $itemId;
    $this->editingItemName = $item->name;
    $this->editingItemAmount = (string) ($item->amount / 100);
}

public function updateItem(): void
{
    $this->editingItemAmount = sanitize_money_input($this->editingItemAmount);

    $validated = $this->validate([
        'editingItemName' => ['required', 'string', 'max:255'],
        'editingItemAmount' => ['required', 'numeric', 'min:0.01'],
    ]);

    $item = SpendingPlanItem::findOrFail($this->editingItemId);

    $item->update([
        'name' => $validated['editingItemName'],
        'amount' => (int) round($validated['editingItemAmount'] * 100),
    ]);

    $this->cancelEdit();
    $this->spendingPlan->unsetRelation('items');
    unset($this->plan);
}

public function cancelEdit(): void { editingItemId = null; editingItemName = ''; editingItemAmount = ''; }
public function confirmRemoveItem(int $itemId): void { $this->confirmingDeleteItemId = $itemId; }
public function cancelRemoveItem(): void { $this->confirmingDeleteItemId = null; }

public function removeItem(int $itemId): void
{
    $item = SpendingPlanItem::findOrFail($itemId);

    $item->delete();
    $this->confirmingDeleteItemId = null;
    $this->spendingPlan->unsetRelation('items');
    unset($this->plan);
}

public function reorderItems(string $category, array $orderedIds): void
{
    abort_unless(in_array($category, array_column(SpendingCategory::cases(), 'value')), 422);
    abort_if($category === SpendingCategory::GuiltFree->value, 422);

    $validIds = $this->spendingPlan->items()
        ->where('category', $category)
        ->pluck('id')
        ->all();

    foreach ($orderedIds as $position => $id) {
        abort_unless(in_array((int) $id, $validIds), 403);
        SpendingPlanItem::where('id', $id)->update(['sort_order' => $position]);
    }

    $this->spendingPlan->unsetRelation('items');
    unset($this->plan);
}
```

What the user sees (exact strings):
- "← Back to plan" link (to dashboard). `x-page-heading` eyebrow "Edit Plan", title = plan name (the model's name; no subtitle).
- Card eyebrow "Plan Details". Form (wire:submit="updatePlan"), 2-col grid:
  - "Plan name" (required)
  - "Monthly take-home" ($ prefix, text, inputmode decimal, required)
  - "Gross monthly income" (description "Your total income before taxes and deductions.", $ prefix)
  - "Pre-tax investments" (description "401(k), HSA, and other pre-tax contributions.", $ prefix)
  - "Fixed costs buffer" (description "Percentage added to fixed costs for unexpected expenses.", number, step 1, min 0, max 30, required, % suffix)
  - Button "Save details" (primary, submit) and action message "Saved." (shown briefly on `plan-updated` event, via `x-action-message`).
  - Save trigger for plan details: submit only (button or Enter in a field). No autosave, no blur-save. Stays on the page (no redirect). Does NOT change is_current. Header title uses `$spendingPlan->name` (reflects saved value).
- Three category cards (Fixed Costs, Investments, Savings; in that order), each with: dot, label, percent badge (`{percent}%`, accent vs warm via `isWithinIdeal($percent, $gfHealthy)`), `ideal: {idealLabel}`; `$gfHealthy` = GuiltFree->isWithinIdeal(categoryPercent(GuiltFree)).
  - Item rows (container `data-sortable-category="{category value}"`, only rendered when items exist), each row: drag-handle button (aria-label "Drag to reorder", icon bars-3), name (truncated), `$format_cents(amount)`, and hover-revealed icon buttons: pencil (aria-label "Edit item") and trash (aria-label "Remove item").
  - Inline edit mode (replaces the row content; one at a time via editingItemId): name input + "$" amount input (w-28), both with `wire:keydown.enter="updateItem"`; buttons "Save" (xs primary -> updateItem) and "Cancel" (xs ghost -> cancelEdit). Triggers: Enter key in either input, or Save button. NOT on blur. On validation failure stays in edit mode with errors. Name/amount prefilled via editItem (amount `(string)(cents/100)`).
  - Add row (only if category has < 15 items): name input (id `new-item-name-{category}`, size sm, placeholder `Add {lowercased label} item` e.g. "Add fixed costs item", "Add investments item", "Add savings item"; Enter submits), amount input ($ prefix, placeholder "0.00", Enter submits), icon-only ghost button (plus, aria-label "Add item") -> `addItem('{category}')`. After success the fields clear and the name input is focused via JS. At 15 items the whole add row disappears.
  - Footer: when Fixed Costs and `fixed_costs_misc_percent > 0`: italic row `Miscellaneous buffer ({pct}%)` with `$format_cents(fixedCostsMiscellaneous())`; then "Subtotal" with `$format_cents(categoryTotal(cat))` (Fixed Costs subtotal includes buffer; whole dollars; positive-only formatting here).
  - Edit page uses the live-recomputed plan after each change (unset computed `plan`), so percents/subtotals update after every add/edit/remove/reorder, but NOT after typing unsaved plan-detail changes (percentages use saved plan values).
- Guilt-Free card (read-only): dot, "Guilt-Free", percent badge, `ideal: 20–35%`, total on right with the same negative formatting (`−$X` red when < 0, using `format_cents(abs())`), italic note "Automatically calculated from remaining income". (Different wording than dashboard note.)
- Remove-item confirm modal (`flux:modal wire:model.self="confirmingDeleteItemId"`, opens when the id is set by trash click -> `confirmRemoveItem`): eyebrow "Remove item", heading "Remove this item?", body "This action cannot be undone.", buttons "Cancel" (ghost, -> cancelRemoveItem) and "Remove" (danger, -> `removeItem(id)`). Deleting does NOT renumber sort_order of siblings (gaps allowed).
- Drag-sort: SortableJS from `/vendor/sortable.min.js` (public/vendor/sortable.min.js, loaded via `@assets`). Script:
```js
function initSortables() {
    $wire.$el.querySelectorAll('[data-sortable-category]').forEach(el => {
        if (el._sortable) return;
        el._sortable = Sortable.create(el, {
            handle: '.drag-handle',
            animation: 150,
            ghostClass: 'opacity-30',
            onEnd() {
                $wire.reorderItems(
                    el.dataset.sortableCategory,
                    Array.from(el.children).filter(child => child.dataset.itemId).map(child => child.dataset.itemId)
                );
            }
        });
    });
}
initSortables();
// MutationObserver on $wire.$el re-inits when a [data-sortable-category] node is added (e.g. first item added to empty category)
```
  One Sortable instance per category container; drag only via the handle; no cross-category dragging; on drop the full DOM-ordered id list for that category is sent and `sort_order = array index (0..n-1)` for each id (renumbers whole category, saved immediately, one UPDATE per row). Ids not belonging to that category in the same plan -> 403.

Flux components on edit: flux:input (name, money inputs, % input, inline edit, add row; `size="sm"`/`xs`), flux:button, flux:icon.bars-3, flux:modal, x-action-message, x-page-heading.

### 6D. Show page
Does not exist (edit replaced it; the dashboard's active-plan panel is the read-only detail).

---------------------------------------------------------------------------
## 7. TESTS (spec; Pest + Livewire; all use RefreshDatabase)
---------------------------------------------------------------------------
Notation: `F` = SpendingPlanFactory; `I` = SpendingPlanItemFactory; amounts are cents. "Livewire::test('pages::spending-plans.X')".

### CreateSpendingPlanTest.php
1. create page is displayed: GET create route -> 200.
2. user can create a spending plan: set name 'My Plan', monthly_income '5000.00', call createPlan -> no errors; SpendingPlan count 1, first name 'My Plan'.
3. name is required: name '' -> error `name` rule `required`.
4. monthly income is required: monthly_income '' -> `monthly_income` `required`.
5. monthly income must be positive: monthly_income '0' -> `monthly_income` `min`.
6. income is stored as cents: '5000.00' -> monthly_income 500000.
7. gross income and pre-tax investments are stored as cents: gross '7000.00', pre_tax '500.00' -> 700000, 50000.
8. gross income and pre-tax investments are optional: omitted -> both 0 (no errors).
9. plan is created with default miscellaneous percentage: -> 15.
10. plan can be created with custom miscellaneous percentage: '10' -> 10.
11. miscellaneous percentage cannot exceed 30: '31' -> error `fixed_costs_misc_percent` `max`.
12. user cannot create more than max plans: 6 plans exist; create 'One Too Many' / '5000.00' -> status 422; count remains 6.
13. creating with defaults populates default items: includeDefaults true -> item count == 14 (flatten of DEFAULT_ITEMS); exists 'Rent / Mortgage' in fixed_costs; 'Post-Tax Retirement Savings' in investments; 'Vacations' in savings; every item amount === 0.
14. creating without defaults produces zero items: includeDefaults false -> 0 items.

### CurrentSpendingPlanTest.php
1. first plan created is automatically marked as current: create 'My First Plan' -> `is_current` true.
2. second plan created is not automatically marked as current: existing current plan + create 'Second Plan' -> second `is_current` false.
3. deleting a plan marks the remaining plan as current: A current, B not; dashboard set activePlanId=A, call deletePlan -> B.is_current true.
4. deleting a plan does not change current when multiple remain: A,B not current, C current; delete A -> B false, C true.
5. user can mark a plan as current: markAsCurrent(plan) -> true.
6. marking a plan as current unmarks the previous one: A current, B not; markAsCurrent(B) -> A false, B true.
7. user cannot delete their only plan: one current plan; deletePlan -> status 422; count 1.
8. deleting current plan marks oldest remaining as current: A current, B, C; delete A -> B true, C false.
9. only one plan can be current: two current plans + C; markAsCurrent(C) -> count of is_current == 1.
10. spending plans dashboard shows current badge: current plan 'My Active Plan' -> sees 'My Active Plan' and 'Current'.

### CopySpendingPlanTest.php
1. user can copy a plan from the dashboard: plan {name 'My Plan', monthly_income 500000, gross 700000, pre_tax 50000, is_current true}; items: FixedCosts 'Rent' 150000 sort 0; Investments '401k' 50000 sort 0. copyPlan -> copy 'Copy of My Plan' exists: monthly_income 500000, gross 700000, pre_tax 50000, is_current false, 2 items; Rent item category FixedCosts, amount 150000, sort_order 0.
2. user can copy a plan from the show page: plan 'Original', income 400000, one Savings item 'Emergency Fund' 25000 sort 0 -> copy 'Copy of Original': income 400000, 1 item named 'Emergency Fund'.
3. copied plan preserves miscellaneous percentage: misc 10 -> copy misc 10.
4. copied plan is not marked as current: source current -> copy `is_current` false.
5. user cannot copy plan when at max limit from dashboard: 6 plans; copyPlan(first) -> status 422; count still 6.

### EditSpendingPlanTest.php
1. edit page is accessible: GET edit route -> 200.
2. user can update plan name and income: name 'New Name', monthly_income '6000.00' -> name 'New Name', monthly_income 600000.
3. user can update gross income and pre-tax investments: '8000.00','750.00' -> 800000, 75000.
4. user can update miscellaneous percentage: '10' -> 10.
5. miscellaneous percentage can be set to zero: '0' -> 0.
6. miscellaneous percentage cannot exceed 30: '31' -> error `fixed_costs_misc_percent` `max`; stored remains 15.
7. user can add a line item: newItemNames.fixed_costs 'Rent', newItemAmounts.fixed_costs '1500.00', addItem('fixed_costs') -> 1 item: name 'Rent', amount 150000, category FixedCosts.
8. user can update a line item: editItem(id) then set editingItemName 'Updated Item', editingItemAmount '2000.00', updateItem -> name 'Updated Item', amount 200000 (starting 'Old Item', 100000).
9. user can remove a line item: removeItem(id) -> item gone (no confirm step required by method).
10. deleting a plan cascades to its items: 3 items; `$plan->delete()` -> 0 items for that plan.
11. negative gross income is rejected on create: '-1000.00' -> `gross_monthly_income` `min`.
12. negative pre-tax investments rejected on create: '-500.00' -> `pre_tax_investments` `min`.
13. negative gross income rejected on edit (name 'Test', income '5000.00', gross '-1000.00') -> `min`.
14. negative pre-tax investments rejected on edit ('-500.00') -> `min`.
15. new items get incrementing sort order within category: add fixed_costs 'Rent' '1500.00', fixed_costs 'Utilities' '200.00', investments '401k' '500.00' -> fixed items sort_order 0 then 1; investments item sort_order 0.
16. user can reorder items within a category: items A 'Rent' (0), B 'Utilities' (1), C 'Insurance' (2), all fixed_costs; reorderItems('fixed_costs', [C, A, B]) -> C 0, A 1, B 2.
17. reorder rejects guilt-free category: reorderItems('guilt_free', []) -> status 422.
18. user cannot add more than max items per category: 15 fixed_costs items exist; add 'One Too Many' '100.00' -> status 422; count stays 15.
19. user can delete a plan from dashboard: plan + a current plan; set activePlanId=plan, confirmingDelete true, deletePlan -> plan gone.

### SpendingPlanCalculationTest.php
1. category total is calculated correctly: income 500000, misc 15; FixedCosts items 100000 + 50000 -> categoryTotal(FixedCosts) = **172500** (150000 + 22500).
2. category percent is calculated correctly: income 500000, misc 15, FixedCosts 250000 -> categoryPercent(FixedCosts) = **57.5** ((250000+37500)/500000*100).
3. category percent returns zero when income is zero: income 0 -> **0.0**.
4. guilt free total is auto-calculated: income 500000, misc 15; FC 250000, Inv 50000, Sav 50000 -> GF total **112500** (500000 − (350000 + 37500)); GF percent **22.5**.
5. planned total sums non-guilt-free categories: income 500000, misc 15, FC 300000 -> plannedTotal **345000** (300000 + 45000).
6. zero misc percent excludes buffer: income 500000, misc 0, FC 200000 -> fixedCostsMiscellaneous 0; FC total 200000; GF total 300000.
7. spending category ideal ranges are correct: [50,60], [10,10], [5,10], [20,35], Ignored null.
8. is within ideal true when in range: FixedCosts 55.0, Investments 10.0, Savings 7.5, GuiltFree 25.0.
9. fixed costs below ideal range is still acceptable: FixedCosts 40.0 true; 65.0 false.
10. is within ideal false outside range: Investments 5.0, Savings 15.0, GuiltFree 40.0 -> false.
11. ignored category is never within ideal: Ignored 0 and 50 -> false.
12. spending cases excludes ignored: 4 cases, not containing Ignored.
13. ignored category label & colors: label 'Ignored', badgeColor 'zinc', color 'bg-zinc-400'.
14. investments and savings over ideal acceptable when guilt-free healthy: without flag Investments 15.0 false, Savings 15.0 false; with `guiltFreeIsHealthy: true` Investments 15.0 true, Savings 15.0 true; with flag but under minimum Investments 5.0 false, Savings 3.0 false.

### SpendingPlanDashboardTest.php
1. dashboard is accessible: GET -> 200.
2. dashboard shows plans: plan 'My Test Plan' -> GET sees text.
3. dashboard shows empty state when no plans: sees 'No spending plans yet' and 'Create your first plan'.
4. dashboard shows current badge on current plan: 'Active Plan' current -> sees 'Active Plan', 'Current'.
5. dashboard shows category percentages for each plan: income 500000, misc 0, FC item 250000 -> sees 'Fixed Costs'.
6. mark a plan as current: plan is_current false -> markAsCurrent -> true.
7. marking a plan as current unmarks previous: Old current, New -> Old false, New true.
8. copy a plan redirects to edit page: copyPlan -> assertRedirect(); count 2; 'Copy of Original' exists.
9. copy a plan duplicates its items: item 'Rent' 150000 fixed_costs -> copy has 1 item, name 'Rent', amount 150000.
10. create new plan button is hidden at limit: 6 plans -> assertDontSee('New plan').
11. copy action is hidden at limit: 6 plans -> HTML does not contain `wire:click="copyPlan`.
12. dashboard shows monthly income for each plan: income 450000 -> sees '$4,500' and '/mo'.
13. dashboard shows fixed costs miscellaneous buffer: current plan misc 15, FC item 100000 -> sees 'Miscellaneous buffer (15%)' and '$150'.
14. dashboard hides miscellaneous buffer when percent is zero: current plan misc 0 -> assertDontSee('Miscellaneous buffer').

### tests/Unit/HelpersTest.php (see section 4 table): format_cents: 0->'0'; 50000->'500'; 1234500->'12,345'; (12345,2)->'123.45'; (9999,1)->'100.0'; (1,2)->'0.01'; -50000->'-500'; 100000000->'1,000,000'. sanitize_money_input: '$100'->'100'; '1,000'->'1000'; '1 000'->'1000'; '$1,234,567.89'->'1234567.89'; '100.50'->'100.50'; ''->''; '500'->'500'.

---------------------------------------------------------------------------
## 8. SURPRISING / EDGE CASES
---------------------------------------------------------------------------
1. `plannedTotal()` sums ALL items regardless of category (incl. `guilt_free`/`ignored` items that can only arrive via backup import/factories), whereas the docblock says Fixed+Invest+Savings. So GF total = income − allItems − buffer, and a stray guilt_free item is shown nowhere on the edit page (only the three planned categories are listed) but still reduces GF. Dashboard shows items for all 4 category cards (a GF-category item would show under Guilt-Free but not be added to its total).
2. Percent base is take-home `monthly_income`, NOT gross. gross/pre-tax have zero effect on plan math (display-only on the spending dashboard; pre-tax adds to retirement contribution on the main dashboard/net worth).
3. Fixed Costs percent includes the misc buffer; the emergency-fund runway on the main dashboard also uses the buffered total.
4. Zero income: `categoryPercent` returns 0 for every category (no division). UI/validation prevents it (min 0.01) but import allows `monthly_income >= 0`. With income 0, GF total = −plannedTotal (negative) while its percent shows 0.
5. Negative GF: total can be negative (over-planned). Shown as `−$X` (U+2212) in red; percent shows negative (e.g. -12.5), badge amber; progress bar clamped to 0. Fixed costs: `isWithinIdeal` has no lower bound, so negative/zero percent is "ok".
6. Item amount validation `min:0.01` means $0 items cannot be saved via add or inline edit; but the default line items are created with amount 0, and editing one (even just renaming) requires entering an amount >= 0.01. Items with 0 display as "$0".
7. `addItem` order: validate (name required/max 255, amount numeric >= 0.01) happens BEFORE the category guards; category guard accepts any SpendingCategory value except guilt_free, so `ignored` would be accepted (UI never sends it). Unknown category string -> validation passes then 422.
8. `reorderItems` is non-transactional: it updates rows one by one and aborts 403 on the first id not in that category; earlier ids stay updated. sort_order = array index. It does not verify the id list is complete.
9. sort_order: defaults seeded with ONE global counter 0..13 across categories; `addItem` uses per-category `max+1` (or 0 for first); delete leaves gaps; reorder renumbers 0..n-1; copy preserves values. Items are only ordered by sort_order (no tiebreak) so ties are order-undefined.
10. Plan tab ordering and `ensureCurrentPlan` use `oldest()` = created_at only, no id tiebreak: plans created within the same second have undefined relative order in SQLite (tests rely on insertion order).
11. Percent display: PHP renders float 50.0 as "50" and 57.5 as "57.5"; the stored/computed value is rounded to ONE decimal using round-half-away-from-zero. Parity requires the new app to emulate PHP `round()` (JS Math.round differs for negatives and for float representation, e.g. 1.005-type cases) and `number_format` rounding. Money in the spending pages is always whole dollars (cents are dropped by rounding for display only; $12.50 -> "$13").
12. The 6-plan limit and 15-items-per-category limit are enforced server-side (422) and by hiding UI (New plan button / add row); the create URL itself is not blocked until submit. Copy: abort at count >= 6. Delete: abort if count <= 1 (422). Dashboard hides the delete icon when only one plan.
13. Delete acts on `activePlanId` (selected tab), not an id argument; deleting a non-current plan leaves current unchanged; deleting the current plan promotes the OLDEST remaining plan.
14. `markCurrentIfOnly` only triggers on create (count === 1). Copying never sets current. There's no UI to un-current a plan; "Make current" unsets all others first. DB can hold 0 or >1 current after odd imports (import calls `ensureCurrentPlan` only for the zero case, not for multiple).
15. Importer allows `fixed_costs_misc_percent` up to 100 but UI caps at 30 (edit would then fail validation on save until lowered; DB column is unsignedTinyInteger up to 255).
16. Copy name "Copy of X" is not length-limited (could exceed 255 chars; the edit form would then fail `max:255` validation on save).
17. Validation uses `numeric` on strings: accepts forms like "1e3", ".5", "+5", " 5" is stripped of spaces by sanitize; "5,000" ok; "(500)", "€5", "5k" fail "must be a number". Cents conversion via float multiply + round (e.g. "19.99" -> 1999). "0.005" fails min 0.01; "0.014" for amount passes and becomes round(1.4)=1 cent. No maximum on amounts/income in UI.
18. `fixed_costs_misc_percent` validation `integer` on a string input: "15" ok, "15.0" and "" fail (empty -> required error since Livewire converts '' to null).
19. Edit page pre-fills money fields with unformatted decimal strings (no thousands separators, no trailing zeros: "5000", "1500.5"), and gross/pre-tax pre-fill as empty when 0.
20. Edit page: percentages/subtotals reflect saved DB state only; unsaved changes in the plan-details form do not preview.
21. Dashboard tab item count uses all items, shown as "N item(s)" (plural via Str::plural: "1 item", otherwise "items"). Windfall panel and its Save/Cancel logic live on the spending dashboard page (separate table).
22. Page copy uses "plan" wording; the word "budget" appears nowhere in the spending-plan UI (consistent with the project's terminology rule). The delete-plan trash button's aria-label is "Delete plan"; other icon-only buttons: "Drag to reorder", "Edit item", "Remove item", "Add item", "Edit windfall plan" (all have aria-labels).
