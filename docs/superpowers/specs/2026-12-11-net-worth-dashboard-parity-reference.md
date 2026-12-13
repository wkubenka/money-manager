# Old Laravel app: Net Worth + Dashboard behavioral reference (commit 1085625)

Source files read (all via `git show 1085625:<path>`): app/Enums/AccountCategory.php, app/Models/{NetWorthAccount,Profile,RichLifeVision,RichLifeVisionCategory,WindfallPlan,Expense}.php, database/migrations (net_worth_accounts, profiles, rich_life_visions, rich_life_vision_categories, windfall_plan, seed_default_emergency_fund, add_emergency_fund_months_to_profiles, remove_auth_and_user_scoping), database/factories/NetWorthAccountFactory.php, app/Services/{DataImporter,DebtPayoffCalculator}.php, routes/{web,net-worth}.php, resources/views/layouts/app/sidebar.blade.php, resources/views/components/page-heading.blade.php, resources/views/pages/net-worth/⚡index.blade.php, resources/views/pages/⚡dashboard.blade.php, tests/Feature/{DashboardTest,DebtPayoffCalculatorTest}.php, tests/Feature/NetWorth/{ManageNetWorthAccountsTest,NetWorthCalculationTest}.php, and docs/superpowers/specs/2026-05-09-customizable-emergency-fund-target-design.md.

Not repeated here (see `2026-12-09-spending-plans-parity-reference.md`): SpendingPlan math (`categoryTotal`, `categoryPercent`, `fixedCostsMiscellaneous`, §1/§3), `SpendingCategory` enum, labels, colors, `isWithinIdeal` and `spendingCases()` (§2), `format_cents` / `sanitize_money_input` (§4), the windfall panel markup and save logic (§3 "Windfall plan"). Quick reminders of the two helpers because every number below goes through them:

- `format_cents(int $cents, int $decimals = 0): string` = `number_format($cents / 100, $decimals)` (PHP: "," thousands, "." decimal, rounds half AWAY from zero, never returns "-0"). Everything on these two pages uses `decimals = 0` (whole dollars) EXCEPT the dashboard "Recent Expenses" amounts which use `format_cents($e->amount, 2)`.
- `sanitize_money_input(string $v)` = `str_replace([',', '$', ' '], '', $v)`.

Terminology note: the old UI uses "plan" wording throughout. Dashboard copy says "Spending Plan", "on current plan".

---------------------------------------------------------------------------
## 0. ROUTES, NAV AND PAGE FRAMES
---------------------------------------------------------------------------

`routes/web.php` (verbatim):

```php
<?php

use Illuminate\Support\Facades\Route;

Route::redirect('/', '/dashboard');

Route::view('/privacy', 'privacy')->name('privacy');

Route::get('/offline', function () {
    return view('offline');
});

Route::livewire('dashboard', 'pages::dashboard')
    ->name('dashboard');

require __DIR__.'/settings.php';
require __DIR__.'/spending-plans.php';
require __DIR__.'/net-worth.php';
require __DIR__.'/expenses.php';
require __DIR__.'/debt-payoff.php';
```

`routes/net-worth.php` (verbatim):

```php
<?php

use Illuminate\Support\Facades\Route;

Route::livewire('net-worth', 'pages::net-worth.index')
    ->name('net-worth.index');
```

- `/` redirects to `/dashboard`. Dashboard route name `dashboard` (Livewire component `pages::dashboard`); Net Worth route `/net-worth`, name `net-worth.index` (component `pages::net-worth.index`).
- Sidebar (`resources/views/layouts/app/sidebar.blade.php`), verbatim data:

```php
$hasDebt = \App\Models\NetWorthAccount::where('category', 'debt')->exists();

$navGroups = [
    [
        'items' => [
            ['id' => 'dashboard', 'label' => 'Dashboard', 'icon' => 'squares-2x2', 'href' => route('dashboard'), 'current' => request()->routeIs('dashboard')],
        ],
    ],
    [
        'heading' => 'Plan',
        'items' => array_filter([
            ['id' => 'spending', 'label' => 'Spending Plans', 'icon' => 'queue-list', 'href' => route('spending-plans.dashboard'), 'current' => request()->routeIs('spending-plans.*')],
            $hasDebt
                ? ['id' => 'debt', 'label' => 'Debt Payoff', 'icon' => 'clock', 'href' => route('debt-payoff.index'), 'current' => request()->routeIs('debt-payoff.*')]
                : null,
        ]),
    ],
    [
        'heading' => 'Track',
        'items' => [
            ['id' => 'networth', 'label' => 'Net Worth', 'icon' => 'arrow-trending-up', 'href' => route('net-worth.index'), 'current' => request()->routeIs('net-worth.*')],
            ['id' => 'expenses', 'label' => 'Expenses', 'icon' => 'credit-card', 'href' => route('expenses.index'), 'current' => request()->routeIs('expenses.*')],
        ],
    ],
];
```
  - Group 1 has no heading: "Dashboard" (icon `squares-2x2`, active only on route `dashboard`).
  - Group "Plan": "Spending Plans", then "Debt Payoff" (icon `clock`, route `debt-payoff.index`) ONLY IF at least one `net_worth_accounts` row has `category = 'debt'`. The rule ignores balance, interest rate and minimum payment: a debt account with balance 0 (impossible via UI, possible via import) or with no APR still shows the nav entry.
  - Group "Track": "Net Worth" (icon `arrow-trending-up`, active on any `net-worth.*` route), "Expenses".
  - Active item styling: `bg-[color-mix(in_srgb,var(--color-vault-accent)_15%,transparent)] border-vault-accent`, icon `text-vault-accent`, label `font-semibold text-vault-text`, plus a 5px accent dot at the right (`ml-auto block size-[5px] rounded-full bg-vault-accent`). Inactive: `border-transparent hover:bg-vault-card-hov`, icon `text-vault-muted`, label `font-normal text-vault-textsub`.
  - Brand block links to `route('dashboard')`.
- `<x-page-heading>` (`resources/views/components/page-heading.blade.php`, verbatim):

```blade
@props(['title', 'subtitle' => null, 'eyebrow' => null])

<div class="relative mb-7 w-full">
    @if($eyebrow)
        <div class="eyebrow mb-1.5" style="letter-spacing: 0.15em;">{{ __($eyebrow) }}</div>
    @endif
    <h1 class="font-display text-[30px] leading-[1.1] text-vault-text">{{ __($title) }}</h1>
    @if($subtitle)
        <p class="mt-1.5 text-[13px] text-vault-textsub">{{ __($subtitle) }}</p>
    @endif
</div>
```

  The Net Worth page uses it; the Dashboard does NOT (it has its own hero). Props are passed through `__()` (translation passthrough, so text is output HTML-escaped: `What you own & owe` renders as `What you own &amp; owe`).

---------------------------------------------------------------------------
## 1. DATA MODEL
---------------------------------------------------------------------------

Single-user app: all four tables below were originally user-scoped (`user_id` FK, cascadeOnDelete) and `2026_03_08_162930_remove_auth_and_user_scoping` dropped `user_id` (and the `users` table) from `net_worth_accounts` and `rich_life_visions`. `rich_life_vision_categories` and `profiles` were created after, with no `user_id`. No unique constraints anywhere here (no unique index on name, no DB constraint that only one `is_emergency_fund` exists, no DB constraint on a single profile row).

### net_worth_accounts (net columns)
| column | type | null | default | origin |
|---|---|---|---|---|
| id | bigint autoinc PK | no | | create 2026_02_06_000004 |
| category | string (stores enum value: `assets`/`investments`/`savings`/`debt`) | no | none | create |
| name | string (varchar 255) | no | none | create |
| balance | integer (cents; signed, NOT unsigned) | no | none | create |
| sort_order | unsignedSmallInteger | no | 0 | create |
| is_emergency_fund | boolean | no | false | 2026_02_07_211003 |
| minimum_payment | integer (cents) | yes | NULL | 2026_03_14_000001 |
| interest_rate | decimal(5,2) (percent APR, e.g. 24.99) | yes | NULL | 2026_03_14_000001 |
| created_at, updated_at | timestamps | yes | | create |

No FK, no index other than the PK (the user_id FK/index was dropped).

### profiles (the single-row "profile" table; table name is `profiles`)
| column | type | null | default | origin |
|---|---|---|---|---|
| id | bigint PK | no | | 2026_03_08_162839 |
| date_of_birth | date | yes | NULL | |
| retirement_age | unsignedSmallInteger | yes | 65 | |
| expected_return | decimal(4,1) (percent per year) | yes | 7.0 | |
| withdrawal_rate | decimal(4,1) (percent) | yes | 4.0 | |
| emergency_fund_months | unsignedSmallInteger | no | 6 | 2026_05_09_151103 (`->after('withdrawal_rate')`) |
| created_at, updated_at | | yes | | |

`Profile::instance()` = `static::firstOrCreate([])` (empty attributes) then `refresh()` if just created so the DB defaults (65 / 7.0 / 4.0 / 6, DOB null) are loaded onto the model. So a fresh profile row is created lazily on first access with retirement_age 65, expected_return 7.0, withdrawal_rate 4.0, emergency_fund_months 6, date_of_birth NULL. (The migration from the old per-user `users` columns `current_age`/`retirement_age`/`expected_return`/`withdrawal_rate`/`date_of_birth` is history only; the `profiles` table was created fresh with the same defaults.)

### rich_life_vision_categories
| column | type | null | default |
|---|---|---|---|
| id | bigint PK | no | |
| name | string (255) | no | none |
| sort_order | integer (signed) | no | 0 |
| created_at, updated_at | | yes | |

### rich_life_visions
| column | type | null | default | origin |
|---|---|---|---|---|
| id | bigint PK | no | | 2026_02_08_222030 |
| rich_life_vision_category_id | FK -> rich_life_vision_categories.id, `->nullable()->constrained()->nullOnDelete()` (positioned `after('id')`) | yes | NULL | 2026_03_11_000002 |
| text | string (255) | no | none | |
| sort_order | integer (signed) | no | 0 | |
| created_at, updated_at | | yes | | |

FK behavior: deleting a category sets `rich_life_vision_category_id` to NULL on its visions (visions become uncategorized; they are NOT deleted). Laravel's SQLite connection enables `PRAGMA foreign_keys = ON` by default, which is what makes `nullOnDelete` work (test: "deleting a category uncategorizes its visions"). In the new app, foreign keys must be on, or the category delete must null the visions explicitly. Note: the importer toggles `PRAGMA foreign_keys` OFF during table wipe/drop and back ON.

### windfall_plan (not in scope of this page, but the Dashboard class reads/writes it: see §3)
Single row; four unsignedTinyInteger percents with defaults 30 / 50 / 10 / 10 (savings, investments, guilt_free, debt). Full model, verbatim:

```php
<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class WindfallPlan extends Model
{
    protected $table = 'windfall_plan';

    protected $fillable = [
        'savings_percent',
        'investments_percent',
        'guilt_free_percent',
        'debt_percent',
    ];

    protected function casts(): array
    {
        return [
            'savings_percent' => 'integer',
            'investments_percent' => 'integer',
            'guilt_free_percent' => 'integer',
            'debt_percent' => 'integer',
        ];
    }

    /**
     * Return the single windfall plan row, creating it with defaults if absent.
     */
    public static function instance(): static
    {
        return static::firstOrCreate([], [
            'savings_percent' => 30,
            'investments_percent' => 50,
            'guilt_free_percent' => 10,
            'debt_percent' => 10,
        ]);
    }

    /**
     * Return the four split buckets as a labelled array for the view.
     *
     * @return array<int, array{key: string, label: string, color: string, percent: int}>
     */
    public function buckets(): array
    {
        return [
            ['key' => 'savings',     'label' => 'Savings',     'color' => 'cyan',    'percent' => $this->savings_percent],
            ['key' => 'investments', 'label' => 'Investments', 'color' => 'emerald', 'percent' => $this->investments_percent],
            ['key' => 'guilt_free',  'label' => 'Guilt-Free',  'color' => 'purple',  'percent' => $this->guilt_free_percent],
            ['key' => 'debt',        'label' => 'Debt',        'color' => 'blue',    'percent' => $this->debt_percent],
        ];
    }

    /**
     * Validate that the four splits sum to 100.
     */
    public function splitsAreValid(): bool
    {
        return ($this->savings_percent
            + $this->investments_percent
            + $this->guilt_free_percent
            + $this->debt_percent) === 100;
    }
}
```

### Models (verbatim)

`app/Enums/AccountCategory.php`:

```php
<?php

namespace App\Enums;

enum AccountCategory: string
{
    case Assets = 'assets';
    case Investments = 'investments';
    case Savings = 'savings';
    case Debt = 'debt';

    public function label(): string
    {
        return match ($this) {
            self::Assets => 'Assets',
            self::Investments => 'Investments',
            self::Savings => 'Savings',
            self::Debt => 'Debt',
        };
    }

    public function color(): string
    {
        return match ($this) {
            self::Assets => 'bg-blue-500',
            self::Investments => 'bg-emerald-500',
            self::Savings => 'bg-purple-500',
            self::Debt => 'bg-red-500',
        };
    }

    /**
     * Hex color for the Vault design palette.
     */
    public function vaultColor(): string
    {
        return match ($this) {
            self::Assets => '#6da6d8',      // blue
            self::Investments => '#4ebb78', // sage
            self::Savings => '#c8a96e',     // warm
            self::Debt => '#e07070',        // red
        };
    }

    /**
     * Brief description shown under the label in Net Worth cards.
     */
    public function description(): string
    {
        return match ($this) {
            self::Assets => 'Things you own',
            self::Investments => 'Money working for you',
            self::Savings => 'Cash reserves',
            self::Debt => 'What you owe',
        };
    }

    /**
     * Whether this category is subtracted from the net worth total.
     */
    public function isDeducted(): bool
    {
        return $this === self::Debt;
    }
}
```

Summary table of the enum (case order is significant: `AccountCategory::cases()` is Assets, Investments, Savings, Debt and every list/bar/legend iterates in this order):

| case | value | label() | description() | vaultColor() | color() (legacy Tailwind class, unused by these two pages) | isDeducted() |
|---|---|---|---|---|---|---|
| Assets | assets | Assets | Things you own | #6da6d8 (blue) | bg-blue-500 | false |
| Investments | investments | Investments | Money working for you | #4ebb78 (sage) | bg-emerald-500 | false |
| Savings | savings | Savings | Cash reserves | #c8a96e (warm) | bg-purple-500 | false |
| Debt | debt | Debt | What you owe | #e07070 (red) | bg-red-500 | true |

`app/Models/NetWorthAccount.php`:

```php
<?php

namespace App\Models;

use App\Enums\AccountCategory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class NetWorthAccount extends Model
{
    /** @use HasFactory<\Database\Factories\NetWorthAccountFactory> */
    use HasFactory;

    protected $fillable = [
        'category',
        'name',
        'balance',
        'sort_order',
        'is_emergency_fund',
        'minimum_payment',
        'interest_rate',
    ];

    protected function casts(): array
    {
        return [
            'category' => AccountCategory::class,
            'balance' => 'integer',
            'sort_order' => 'integer',
            'is_emergency_fund' => 'boolean',
            'minimum_payment' => 'integer',
            'interest_rate' => 'decimal:2',
        ];
    }
}
```

`app/Models/Profile.php`:

```php
<?php

namespace App\Models;

use Database\Factories\ProfileFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class Profile extends Model
{
    /** @use HasFactory<ProfileFactory> */
    use HasFactory;

    protected $fillable = [
        'date_of_birth',
        'retirement_age',
        'expected_return',
        'withdrawal_rate',
        'emergency_fund_months',
    ];

    protected function casts(): array
    {
        return [
            'date_of_birth' => 'date',
            'retirement_age' => 'integer',
            'expected_return' => 'decimal:1',
            'withdrawal_rate' => 'decimal:1',
            'emergency_fund_months' => 'integer',
        ];
    }

    public static function instance(): static
    {
        $profile = static::firstOrCreate([]);

        if ($profile->wasRecentlyCreated) {
            $profile->refresh();
        }

        return $profile;
    }

    public function age(): ?int
    {
        return $this->date_of_birth?->age;
    }
}
```

Profile notes: `age()` is defined but NOT used by either page (both pages compute `Carbon::parse($dob)->age` themselves). `expected_return` / `withdrawal_rate` cast `decimal:1` means reading gives a STRING with 1 decimal (e.g. `"7.0"`, `"4.0"`); both pages immediately do `(float) $profile->expected_return`. `interest_rate` cast `decimal:2` reads as a string with 2 decimals (`"6.50"`, `"24.99"`, `"0.00"`); tests assert `->toBe('24.99')`. `date_of_birth` cast `date` is a Carbon (start of day).

`app/Models/RichLifeVision.php`:

```php
<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class RichLifeVision extends Model
{
    /** @use HasFactory<\Database\Factories\RichLifeVisionFactory> */
    use HasFactory;

    protected $fillable = [
        'rich_life_vision_category_id',
        'text',
        'sort_order',
    ];

    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
        ];
    }

    /** @return BelongsTo<RichLifeVisionCategory, $this> */
    public function category(): BelongsTo
    {
        return $this->belongsTo(RichLifeVisionCategory::class, 'rich_life_vision_category_id');
    }
}
```

`app/Models/RichLifeVisionCategory.php`:

```php
<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class RichLifeVisionCategory extends Model
{
    /** @use HasFactory<\Database\Factories\RichLifeVisionCategoryFactory> */
    use HasFactory;

    protected $fillable = [
        'name',
        'sort_order',
    ];

    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
        ];
    }

    /** @return HasMany<RichLifeVision, $this> */
    public function visions(): HasMany
    {
        return $this->hasMany(RichLifeVision::class)->orderBy('sort_order')->orderBy('id');
    }
}
```

Note: `visions()` orders by `sort_order` then `id` (deterministic tiebreak), as does `uncategorizedVisions`. There are no boot hooks, observers, global scopes or events on any of these models. `NetWorthAccount` has NO relationships and NO scopes.

### Default emergency-fund seed (verbatim) `2026_03_08_203425_seed_default_emergency_fund.php`

```php
<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Ensure a default Emergency Fund account exists for the single-user desktop app.
     * The old per-user migration only created one when users existed in the users table,
     * which is empty on a fresh install (and later dropped entirely).
     */
    public function up(): void
    {
        $exists = DB::table('net_worth_accounts')
            ->where('is_emergency_fund', true)
            ->exists();

        if (! $exists) {
            DB::table('net_worth_accounts')->insert([
                'category' => 'savings',
                'name' => 'Emergency Fund',
                'balance' => 0,
                'sort_order' => 0,
                'is_emergency_fund' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        // Only delete if balance is still 0 (untouched default)
        DB::table('net_worth_accounts')
            ->where('is_emergency_fund', true)
            ->where('balance', 0)
            ->delete();
    }
};
```

The earlier migration `2026_02_07_211003_add_is_emergency_fund_to_net_worth_accounts_table` ALSO inserts one such row per existing `users` row (category `savings`, name `Emergency Fund`, balance 0, sort_order 0, is_emergency_fund true); in a fresh single-user install `users` is empty, which is why 2026_03_08_203425 was added. Net result for a fresh DB: exactly one row `{category: 'savings', name: 'Emergency Fund', balance: 0, sort_order: 0, is_emergency_fund: true, minimum_payment: NULL, interest_rate: NULL}`.

`add_emergency_fund_months_to_profiles_table` (verbatim `up()`):

```php
Schema::table('profiles', function (Blueprint $table) {
    $table->unsignedSmallInteger('emergency_fund_months')->default(6)->after('withdrawal_rate');
});
```

Design doc (`docs/superpowers/specs/2026-05-09-customizable-emergency-fund-target-design.md`) said the allowed range is 1-24, the Blade input should be `min="1"`, and test "out of range" values are `0` and `25`. THE SHIPPED CODE DISAGREES (min is 3): see §3 `updatedEmergencyFundMonths` and the tests (`2` => reverts). The shipped code and tests are authoritative.

### Backup import rules (DataImporter) for these tables

Validation (verbatim excerpts of `validate()`; every key is under `Validator::make($data, [...])`):

```php
'meta' => 'required|array',
'meta.app' => ['required', Rule::in(['Astute Money'])],
'meta.migration' => 'required|string',

'profile' => 'required|array',
'profile.date_of_birth' => 'nullable|date_format:Y-m-d',
'profile.retirement_age' => 'nullable|integer|min:1',
'profile.expected_return' => 'nullable|numeric',
'profile.withdrawal_rate' => 'nullable|numeric',
'profile.emergency_fund_months' => 'sometimes|integer|min:1|max:24',

'net_worth_accounts' => 'present|array',
'net_worth_accounts.*.category' => ['required', Rule::in($accountCategoryValues)],
'net_worth_accounts.*.name' => 'required|string|max:255',
'net_worth_accounts.*.balance' => 'required|integer',
'net_worth_accounts.*.sort_order' => 'required|integer|min:0',
'net_worth_accounts.*.is_emergency_fund' => 'sometimes|boolean',
'net_worth_accounts.*.minimum_payment' => 'sometimes|nullable|integer|min:0',
'net_worth_accounts.*.interest_rate' => 'sometimes|nullable|numeric|min:0|max:100',

'rich_life_vision_categories' => 'sometimes|array',
'rich_life_vision_categories.*.name' => 'required|string|max:255',
'rich_life_vision_categories.*.sort_order' => 'required|integer|min:0',

'rich_life_visions' => 'present|array',
'rich_life_visions.*.text' => 'required|string|max:255',
'rich_life_visions.*.sort_order' => 'required|integer|min:0',
'rich_life_visions.*.category_name' => 'nullable|string|max:255',
```
(`$accountCategoryValues` = `['assets','investments','savings','debt']`.) After validation passes, `meta.migration` is compared as a string with the latest applied migration name: if `$backupMigration > $currentMigration` the only error is `This backup is from a newer version of the app. Please update the app before importing.`

Write path (verbatim of the relevant private methods):

```php
    private function ensureEmergencyFund(): void
    {
        if (! NetWorthAccount::where('is_emergency_fund', true)->exists()) {
            NetWorthAccount::create([
                'category' => AccountCategory::Savings,
                'name' => 'Emergency Fund',
                'balance' => 0,
                'sort_order' => 0,
                'is_emergency_fund' => true,
            ]);
        }
    }
```
```php
    private function importProfile(array $data): void
    {
        $attributes = [
            'date_of_birth' => $data['date_of_birth'],
            'retirement_age' => $data['retirement_age'],
            'expected_return' => $data['expected_return'],
            'withdrawal_rate' => $data['withdrawal_rate'],
        ];

        if (array_key_exists('emergency_fund_months', $data) && Schema::hasColumn('profiles', 'emergency_fund_months')) {
            $attributes['emergency_fund_months'] = $data['emergency_fund_months'];
        }

        Profile::instance()->update($attributes);
    }
```
```php
    private function importNetWorthAccounts(array $accounts): void
    {
        foreach ($accounts as $accountData) {
            NetWorthAccount::create($accountData);
        }
    }

    private function importRichLifeVisionCategories(array $categories): void
    {
        foreach ($categories as $categoryData) {
            RichLifeVisionCategory::create($categoryData);
        }
    }

    private function importRichLifeVisions(array $visions): void
    {
        $categoryMap = Schema::hasTable('rich_life_vision_categories')
            ? RichLifeVisionCategory::pluck('id', 'name')
            : collect();

        foreach ($visions as $visionData) {
            $categoryName = $visionData['category_name'] ?? null;
            unset($visionData['category_name']);

            if ($categoryName && $categoryMap->has($categoryName)) {
                $visionData['rich_life_vision_category_id'] = $categoryMap->get($categoryName);
            }

            RichLifeVision::create($visionData);
        }
    }
```

Import order inside the transaction: profile, spending plans, net_worth_accounts, rich_life_vision_categories, rich_life_visions, expense_accounts, windfall, debt scenarios. Before it, ALL data tables are deleted (so migration-seeded rows, including the default Emergency Fund row, are wiped), after it `migrate` runs the remaining migrations, then `SpendingPlan::ensureCurrentPlan()` and `ensureEmergencyFund()` run. Consequences:

1. **Emergency-fund invariant**: after any import, at least one `net_worth_accounts` row with `is_emergency_fund = true` exists. If none was in the backup, one is created: category `savings`, name `Emergency Fund`, balance 0, sort_order 0, is_emergency_fund true. The check is only `exists()` on the flag: it does NOT check category, name, or that there is exactly one. A backup may contain two flagged rows, or a flagged row whose category is `debt`, and both are kept as-is.
2. Account rows are written with `NetWorthAccount::create($accountData)` (mass-assignment of whatever keys are present that are `$fillable`; `id`, `created_at`, `updated_at` from the backup are ignored, so timestamps are reset to import time). Rows are inserted in backup array order, which defines ascending `id`.
3. `balance` may be negative or zero in a backup (`integer` only); the UI cannot create those (min 0.01).
4. Missing optional account keys: `is_emergency_fund` defaults false (DB), `minimum_payment`/`interest_rate` NULL.
5. `importProfile` reads `$data['date_of_birth']`, `['retirement_age']`, `['expected_return']`, `['withdrawal_rate']` WITHOUT null coalescing: validation only says `nullable`, not `present`, so a profile object missing one of those keys would raise an "Undefined array key" error in the old app. `emergency_fund_months` is only applied when the key exists in the backup and the column exists in the (older) schema; otherwise the DB default 6 stands. The profile row is `Profile::instance()->update(...)` (single row).
6. Visions: `category_name` (not an id) links a vision to a category. Lookup is `RichLifeVisionCategory::pluck('id', 'name')` so duplicate category names collapse (last row's id wins), an unknown or null `category_name` leaves the vision uncategorized, and `category_name` is stripped before insert. Category `sort_order`/vision `sort_order` are copied as given.
7. `rich_life_vision_categories` is optional (`sometimes`); a missing key imports zero categories (`?? []`). `rich_life_visions` must be present (may be empty).

---------------------------------------------------------------------------

## 2. NET WORTH PAGE: route `net-worth.index` (resources/views/pages/net-worth/⚡index.blade.php)

Livewire component `pages::net-worth.index`. Single page: heading, summary card, a 2-column grid (left: four category cards with inline CRUD; right: Retirement Estimator card), and one delete-confirmation modal. There is no reordering on this page (no drag handles, no sort_order editing). There is no category-change UI: an existing account can never move between categories (edit changes only name, balance and, for debt, APR / minimum payment). Because of that, there is no code anywhere that touches `is_emergency_fund` or the debt fields on a category change.

### 2.1 Component class (verbatim, lines 1-288)

```php
<?php

use App\Enums\AccountCategory;
use App\Enums\SpendingCategory;
use App\Models\NetWorthAccount;
use App\Models\Profile;
use App\Models\SpendingPlan;
use Livewire\Attributes\Computed;
use Livewire\Component;

new class extends Component {
    // Per-category new account form
    public array $newAccountNames = [];
    public array $newAccountBalances = [];
    public array $newAccountMinPayments = [];
    public array $newAccountInterestRates = [];

    // Inline editing
    public ?int $editingAccountId = null;
    public string $editingAccountName = '';
    public string $editingAccountBalance = '';
    public string $editingMinPayment = '';
    public string $editingInterestRate = '';

    // Retirement assumptions
    public ?string $dateOfBirth = null;
    public ?int $retirementAge = null;
    public ?float $expectedReturn = null;
    public ?float $withdrawalRate = null;
    public bool $retirementEditing = false;

    // Delete confirmation
    public ?int $confirmingDeleteAccountId = null;

    public function mount(): void
    {
        $profile = Profile::instance();
        $this->dateOfBirth = $profile->date_of_birth?->format('Y-m-d');
        $this->retirementAge = $profile->retirement_age;
        $this->expectedReturn = (float) $profile->expected_return;
        $this->withdrawalRate = (float) $profile->withdrawal_rate;
    }

    public function saveRetirementSettings(): void
    {
        $this->validate([
            'dateOfBirth' => ['nullable', 'date', 'before:today'],
            'retirementAge' => ['nullable', 'integer', 'min:1', 'max:120'],
            'expectedReturn' => ['nullable', 'numeric', 'min:0', 'max:30'],
            'withdrawalRate' => ['nullable', 'numeric', 'min:0', 'max:30'],
        ]);

        Profile::instance()->update([
            'date_of_birth' => $this->dateOfBirth,
            'retirement_age' => $this->retirementAge,
            'expected_return' => $this->expectedReturn,
            'withdrawal_rate' => $this->withdrawalRate,
        ]);
    }

    #[Computed]
    public function retirementProjection(): ?array
    {
        if (! $this->dateOfBirth || ! $this->retirementAge) {
            return null;
        }

        $currentAge = \Carbon\Carbon::parse($this->dateOfBirth)->age;
        if ($this->retirementAge <= $currentAge) {
            return null;
        }

        $investmentBalance = (int) $this->accounts
            ->where('category', AccountCategory::Investments)
            ->sum('balance');

        $plan = SpendingPlan::where('is_current', true)->first()?->load('items');
        $monthlyContribution = $plan
            ? $plan->categoryTotal(SpendingCategory::Investments) + ($plan->pre_tax_investments ?? 0)
            : 0;

        $yearsToRetirement = $this->retirementAge - $currentAge;
        $monthsToRetirement = $yearsToRetirement * 12;
        $monthlyRate = pow(1 + ($this->expectedReturn ?? 0) / 100, 1 / 12) - 1;

        if ($monthlyRate > 0) {
            $growthFactor = pow(1 + $monthlyRate, $monthsToRetirement);
            $projectedCents = (int) round(
                ($investmentBalance * $growthFactor) + ($monthlyContribution * ($growthFactor - 1) / $monthlyRate)
            );
        } else {
            $projectedCents = $investmentBalance + ($monthlyContribution * $monthsToRetirement);
        }

        $safeMonthlyCents = $this->withdrawalRate
            ? (int) round($projectedCents * ($this->withdrawalRate / 100) / 12)
            : 0;

        return [
            'current_age' => $currentAge,
            'years_to_retirement' => $yearsToRetirement,
            'invested_today' => $investmentBalance,
            'monthly_contribution' => $monthlyContribution,
            'projected_cents' => $projectedCents,
            'safe_monthly_cents' => $safeMonthlyCents,
        ];
    }

    #[Computed]
    public function accounts()
    {
        return NetWorthAccount::query()
            ->orderBy('category')
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get();
    }

    #[Computed]
    public function netWorth(): int
    {
        $total = 0;

        foreach (AccountCategory::cases() as $category) {
            $categoryTotal = (int) $this->accounts
                ->where('category', $category)
                ->sum('balance');

            $total += $category->isDeducted() ? -$categoryTotal : $categoryTotal;
        }

        return $total;
    }

    public function categoryTotal(AccountCategory $category): int
    {
        return (int) $this->accounts
            ->where('category', $category)
            ->sum('balance');
    }

    public function addAccount(string $category): void
    {
        $this->newAccountBalances[$category] = sanitize_money_input($this->newAccountBalances[$category] ?? '');

        $rules = [
            "newAccountNames.{$category}" => ['required', 'string', 'max:255'],
            "newAccountBalances.{$category}" => ['required', 'numeric', 'min:0.01'],
        ];
        $attributes = [
            "newAccountNames.{$category}" => 'account name',
            "newAccountBalances.{$category}" => 'balance',
        ];

        if ($category === AccountCategory::Debt->value) {
            $this->newAccountMinPayments[$category] = sanitize_money_input($this->newAccountMinPayments[$category] ?? '');

            $rules["newAccountMinPayments.{$category}"] = ['nullable', 'numeric', 'min:0'];
            $rules["newAccountInterestRates.{$category}"] = ['nullable', 'numeric', 'min:0', 'max:100'];
            $attributes["newAccountMinPayments.{$category}"] = 'minimum payment';
            $attributes["newAccountInterestRates.{$category}"] = 'interest rate';
        }

        $this->validate($rules, [], $attributes);

        abort_unless(
            in_array($category, array_column(AccountCategory::cases(), 'value')),
            422
        );

        $data = [
            'category' => $category,
            'name' => $this->newAccountNames[$category],
            'balance' => (int) round($this->newAccountBalances[$category] * 100),
        ];

        if ($category === AccountCategory::Debt->value) {
            $minPayment = $this->newAccountMinPayments[$category] ?? '';
            $interestRate = $this->newAccountInterestRates[$category] ?? '';

            $data['minimum_payment'] = $minPayment !== '' ? (int) round($minPayment * 100) : null;
            $data['interest_rate'] = $interestRate !== '' ? $interestRate : null;
        }

        NetWorthAccount::create($data);

        $this->newAccountNames[$category] = '';
        $this->newAccountBalances[$category] = '';
        $this->newAccountMinPayments[$category] = '';
        $this->newAccountInterestRates[$category] = '';
        unset($this->accounts, $this->netWorth);

        $this->js("document.getElementById('new-account-name-{$category}')?.focus()");
    }

    public function editAccount(int $accountId): void
    {
        $account = NetWorthAccount::findOrFail($accountId);

        $this->editingAccountId = $accountId;
        $this->editingAccountName = $account->name;
        $this->editingAccountBalance = number_format($account->balance / 100, 2, '.', '');

        if ($account->category === AccountCategory::Debt) {
            $this->editingMinPayment = $account->minimum_payment !== null
                ? number_format($account->minimum_payment / 100, 2, '.', '')
                : '';
            $this->editingInterestRate = $account->interest_rate ?? '';
        }
    }

    public function updateAccount(): void
    {
        $this->editingAccountBalance = sanitize_money_input($this->editingAccountBalance);

        $account = NetWorthAccount::findOrFail($this->editingAccountId);

        $rules = [
            'editingAccountName' => ['required', 'string', 'max:255'],
            'editingAccountBalance' => ['required', 'numeric', 'min:0.01'],
        ];

        if ($account->category === AccountCategory::Debt) {
            $this->editingMinPayment = sanitize_money_input($this->editingMinPayment);

            $rules['editingMinPayment'] = ['nullable', 'numeric', 'min:0'];
            $rules['editingInterestRate'] = ['nullable', 'numeric', 'min:0', 'max:100'];
        }

        $validated = $this->validate($rules);

        $data = ['balance' => (int) round($validated['editingAccountBalance'] * 100)];

        if (! $account->is_emergency_fund) {
            $data['name'] = $validated['editingAccountName'];
        }

        if ($account->category === AccountCategory::Debt) {
            $data['minimum_payment'] = $validated['editingMinPayment'] !== null && $validated['editingMinPayment'] !== ''
                ? (int) round($validated['editingMinPayment'] * 100)
                : null;
            $data['interest_rate'] = $validated['editingInterestRate'] !== null && $validated['editingInterestRate'] !== ''
                ? $validated['editingInterestRate']
                : null;
        }

        $account->update($data);

        $this->cancelEdit();
        unset($this->accounts, $this->netWorth);
    }

    public function cancelEdit(): void
    {
        $this->editingAccountId = null;
        $this->editingAccountName = '';
        $this->editingAccountBalance = '';
        $this->editingMinPayment = '';
        $this->editingInterestRate = '';
    }


    public function confirmRemoveAccount(int $accountId): void
    {
        $account = NetWorthAccount::findOrFail($accountId);

        if ($account->is_emergency_fund) {
            return;
        }

        $this->confirmingDeleteAccountId = $accountId;
    }

    public function cancelRemoveAccount(): void
    {
        $this->confirmingDeleteAccountId = null;
    }

    public function removeAccount(int $accountId): void
    {
        $account = NetWorthAccount::findOrFail($accountId);
        abort_if($account->is_emergency_fund, 422);

        $account->delete();
        $this->confirmingDeleteAccountId = null;
        unset($this->accounts, $this->netWorth);
    }
}; ?>
```

Behavior notes straight from the code (details of each rule, in order):

**State**: `newAccountNames`, `newAccountBalances`, `newAccountMinPayments`, `newAccountInterestRates` are arrays keyed by category value (`assets`, `investments`, `savings`, `debt`), each category card has its own independent add form. `editingAccountId` (only one account edits at a time, across all categories). `dateOfBirth` is a `Y-m-d` string; `retirementAge` int; `expectedReturn`/`withdrawalRate` floats (set to `(float)` of the decimal strings in `mount`, so a fresh profile gives 7.0 and 4.0; null DB values become `0.0` because `(float) null === 0.0`, NOT null).

**`accounts`** (computed): ALL accounts ordered by `category` (string asc: assets, debt, investments, savings), then `sort_order` asc, then `name` asc (SQLite default BINARY collation: case-sensitive, uppercase letters sort before lowercase). The page re-groups by enum order, so only the within-category order (`sort_order`, then `name`) is visible. IMPORTANT: `addAccount` never sets `sort_order`, so every UI-created account gets the column default 0; so are the seeded Emergency Fund and all factory rows. Net effect: accounts in a category display alphabetically by name (case-sensitive), with `sort_order` only mattering for imported backups that carry nonzero values. There is NO `id` tiebreak: two accounts with the same name and sort_order have unspecified relative order.

**`netWorth`**: sum over `AccountCategory::cases()` of category sum, minus for Debt (`isDeducted()`): `assets + investments + savings - debt`. (int).

**`categoryTotal(AccountCategory)`**: `(int) sum('balance')` for that category (0 when none).

**`addAccount(string $category)`**, in order:
1. `newAccountBalances[$category] = sanitize_money_input(... ?? '')` (strips `,` `$` space, written back into the state so the input shows the cleaned text).
2. Rules: `newAccountNames.{cat}`: `required|string|max:255`; `newAccountBalances.{cat}`: `required|numeric|min:0.01`. Custom attribute names used in messages: `account name`, `balance`, `minimum payment`, `interest rate`. (Messages are Laravel's stock English ones, e.g. "The account name field is required.", "The balance field must be at least 0.01.", "The balance field must be a number.", "The interest rate field must not be greater than 100.", "The account name field must not be greater than 255 characters.". Wording of stock messages is Laravel 12's; the tests only assert rule names `required`, `min`, `max`.)
3. Only when `$category === 'debt'`: min payment is sanitized too, and extra rules `newAccountMinPayments.debt`: `nullable|numeric|min:0`; `newAccountInterestRates.debt`: `nullable|numeric|min:0|max:100`. The interest rate is NOT sanitized (so "5%" or "1,5" fail `numeric`).
4. `validate($rules, [], $attributes)` (stops on first failing call; all rules evaluated and all errors shown).
5. `abort_unless(in_array($category, valid values), 422)` runs AFTER validation (an unknown category key with valid name+balance gives a 422, an unknown key with empty fields gives validation errors first).
6. Create with `category`, `name` (NOT trimmed), `balance = (int) round($newAccountBalances[$category] * 100)` (PHP float multiply on the numeric string then round half away from zero; "1500.50" -> 150050; "0.014" -> 1). Debt only: `minimum_payment = $minPayment !== '' ? (int) round($minPayment*100) : null`, `interest_rate = $interestRate !== '' ? $interestRate : null` (the raw string as typed, e.g. "24.99", "1e1", " 5"; the model cast `decimal:2` then stores it with 2 decimals).
7. Clears all four per-category inputs (name, balance, min payment, interest rate; NOTE even for non-debt categories it resets the debt arrays for that key), then forgets the cached `accounts`/`netWorth`, then runs JS `document.getElementById('new-account-name-{category}')?.focus()` so the name input regains focus for fast entry.
8. Empty strings for optional debt fields: Laravel skips non-implicit rules on empty strings, so blank min payment / APR passes and stores NULL. Debt accounts are therefore creatable with no APR and no min payment (test "debt fields are optional when adding a debt account").
9. Minimum balance 0.01 means a new account can never have a $0 or negative balance. There is no way to enter a negative balance (debts are stored positive and subtracted by the category).

**`editAccount(int $id)`** (`findOrFail`): sets `editingAccountId`, `editingAccountName = name`, `editingAccountBalance = number_format(balance/100, 2, '.', '')` (always 2 decimals, no thousands separator: 150050 -> "1500.50", 200000 -> "2000.00", negative balance -> "-5.00"). Only if the account category is Debt: `editingMinPayment = minimum_payment !== null ? number_format(minimum_payment/100, 2, '.', '') : ''` and `editingInterestRate = $account->interest_rate ?? ''` (the cast string, always 2 decimals e.g. "6.50", "0.00"). Test asserts `editingMinPayment === '200.00'` and `editingInterestRate === '6.50'`. For non-debt accounts those two fields are not touched (they keep whatever they held, which `cancelEdit` resets to '').

**`updateAccount()`**:
1. `editingAccountBalance = sanitize_money_input(...)`; `findOrFail($this->editingAccountId)`.
2. Rules: `editingAccountName`: `required|string|max:255`; `editingAccountBalance`: `required|numeric|min:0.01`. For debt accounts: min payment sanitized; `editingMinPayment`: `nullable|numeric|min:0`; `editingInterestRate`: `nullable|numeric|min:0|max:100` (APR not sanitized). No custom attribute names are passed here, so messages use Laravel's auto-names derived from the property names ("editing account name", "editing account balance", "editing min payment", "editing interest rate").
3. Update data: `balance = (int) round(validated balance * 100)`. `name` is written ONLY IF `! is_emergency_fund` (the emergency fund can't be renamed; the name field is not even rendered for it, and a forged name is silently ignored; validation of `editingAccountName` still runs against the state, so an emergency-fund edit with an emptied name property would still fail `required`, though the UI never exposes that field then. In the test the property is set to 'Renamed', passes, and is ignored).
4. Debt accounts: `minimum_payment` = `(int) round(validated * 100)` or NULL when null/''; `interest_rate` = the validated string or NULL when null/''. So clearing the APR box on edit sets it back to NULL.
5. `cancelEdit()` then forget caches. `category` and `is_emergency_fund` are never written by update.
6. `min:0.01` applies to edits too: an existing account (e.g. an imported $0 or negative balance) cannot be saved until a balance >= 0.01 is entered. Test: balance "0" -> error rule `min`.

**`cancelEdit()`**: resets `editingAccountId = null` and the four editing strings to ''.

**Delete flow**: `confirmRemoveAccount($id)` (`findOrFail`; if the account is the emergency fund it silently returns, so the modal never opens; else sets `confirmingDeleteAccountId`). `cancelRemoveAccount()` clears it. `removeAccount($id)`: `findOrFail`, `abort_if($account->is_emergency_fund, 422)` (test asserts HTTP status 422 and the row still exists), delete, clear `confirmingDeleteAccountId`, forget caches. `removeAccount` does not require the confirm step first (test calls it directly and the row is deleted). The trash button is not rendered for the emergency fund (a blank `size-7` spacer is rendered in its place so alignment is kept).

**`saveRetirementSettings()`**: validate `dateOfBirth`: `nullable|date|before:today`; `retirementAge`: `nullable|integer|min:1|max:120`; `expectedReturn`: `nullable|numeric|min:0|max:30`; `withdrawalRate`: `nullable|numeric|min:0|max:30`. On success `Profile::instance()->update(date_of_birth, retirement_age, expected_return, withdrawal_rate)` with the raw property values (cleared fields save NULL, e.g. clearing the birthday saves NULL; `before:today` means a birthday of today or the future is rejected). If validation fails nothing is saved but the property keeps the invalid value, so the projection below (which reads the PROPERTIES, not the DB) immediately reflects unsaved values for fields that are valid-typed.

**`retirementProjection`** (computed) is documented line by line in §2.3.

### 2.2 Markup walkthrough (all copy verbatim; classes only where they carry meaning)

Root: `<section class="w-full px-10 py-9 max-w-[1320px] mx-auto">`. Top-of-template `@php` (verbatim, lines 290-298):

```blade
@php
    $netWorthCategories = collect(AccountCategory::cases())->map(fn ($c) => [
        'category' => $c,
        'total'    => $this->categoryTotal($c),
    ]);

    $absSumForBar = $netWorthCategories->sum(fn ($r) => abs($r['total']));
    $proj = $this->retirementProjection;
@endphp
```

**Page heading**: `<x-page-heading eyebrow="Net Worth" title="What you own & owe" />` -> eyebrow "Net Worth" (uppercase eyebrow style, letter-spacing 0.15em), h1 "What you own & owe", no subtitle.

**Summary card** (rounded-2xl border bg-vault-card, padding 24px 28px, mb-6):
- Big number: `font-size: 42px; font-weight: 300`, class `text-vault-red` when `netWorth < 0` else `text-vault-text`. Text = `{{ netWorth < 0 ? '-' : '' }}${{ format_cents(abs(netWorth)) }}` (ASCII hyphen-minus here, NOT U+2212). Examples: 32000000 -> `$320,000`; -4000000 -> `-$40,000`; 0 -> `$0`.
- Stacked bar (height 8px, gap 2px): for each category in enum order, `width% = absSumForBar > 0 ? abs(total)/absSumForBar*100 : 0` where `absSumForBar = sum of abs(total) of the 4 categories`; a segment is rendered only when width > 0; segment style `background: vaultColor; opacity: 0.85; border-radius: 3px`. Note debt counts with its absolute value as a segment (it is part of the "size" of the bar, not subtracted). If all totals are 0 no segments render.
- Legend (flex-wrap, gap 24px): for each of the 4 categories: 6px colored dot (vaultColor), label (`category->label()`, 11px, `text-vault-muted`), amount `${{ format_cents($row['total']) }}` (11px, weight 500). Amount color is `var(--color-vault-red)` only when category is Debt AND total > 0, otherwise `var(--color-vault-text)`. Debt amount in the legend has NO minus sign. Always shows all four categories, including zeros ("$0").

**Grid**: `grid-template-columns: 1.7fr 1fr; gap-5`. Left column = four category cards (`flex-col gap-4`), right = retirement card.

**Category card** (one per `AccountCategory::cases()`, padding 20px 24px, always rendered even when empty):
- Header left: 8x8 rounded-[2px] square in vaultColor; label (font-display 16px weight 400, text-vault-text); description under it (10px muted): "Things you own" / "Money working for you" / "Cash reserves" / "What you owe".
- Header right: category total, font-display 18px weight 300: color red when `isDebt && total > 0` else text color. Text = `{{ $isDebt && $total > 0 ? '−' : '' }}${{ format_cents($total) }}` (U+2212 MINUS SIGN here, unlike the summary number). So Debt shows `−$300,000` in red when > 0, `$0` otherwise; other categories show e.g. `$500,000`; a negative asset total (impossible via UI) would print as `$-500` since `format_cents` outputs "-500" after the `$`.
- Account list (only if the category has accounts): rows separated by a `border-t border-vault-card-bd` divider div between rows (not before the first). Rows are `flex items-center justify-between py-2.5 group`.
  - **Display row**: left block: account name (`text-vault-text truncate`, 13px) and, for the emergency fund, a pill right after the name with the text `Emergency Fund` (9px, `text-vault-accent`, background `color-mix(in srgb, var(--color-vault-accent) 15%, transparent)`, 1px border at 35% accent, padding 2px 6px, letter-spacing 0.04em). The pill shows for ANY account with `is_emergency_fund = true` in any category. Debt meta line (only when `$isDebt && ($account->interest_rate || $account->minimum_payment)`), 10px muted, built as:
    ```php
    $debtMeta = [];
    if ($account->interest_rate) {
        $debtMeta[] = $account->interest_rate.'% APR';
    }
    if ($account->minimum_payment) {
        $debtMeta[] = '$'.format_cents($account->minimum_payment).'/mo min';
    }
    // rendered: implode(' · ', $debtMeta)   (separator is space, U+00B7 middle dot, space)
    ```
    Examples: `24.99% APR · $150/mo min`; `6.50% APR` (cast string keeps trailing zero); `$200/mo min` when APR is null. QUIRK: `interest_rate` is the cast STRING `"0.00"` for a 0% account, and PHP treats `"0.00"` as truthy, so 0% APR shows `0.00% APR`; whereas `minimum_payment` 0 (int) is falsy so a $0 minimum is hidden; and `format_cents` rounds the minimum payment to whole dollars (15050 -> `$151/mo min`... half-away: 150.50 -> "151"). If both are falsy (null/0) the meta line is not rendered.
  - Right block: balance `${{ format_cents($account->balance) }}` (13px, weight 500), color `var(--color-vault-red)` for ALL accounts in the Debt category (regardless of amount) else text color; no minus sign on rows. Then two ghost icon buttons shown only on hover (`opacity-0 group-hover:opacity-100 transition`): pencil `aria-label="Edit account"` -> `editAccount(id)`; trash `aria-label="Remove account"` -> `confirmRemoveAccount(id)`. For the emergency fund the trash is replaced by `<div class="size-7" aria-hidden="true"></div>`.
  - **Edit row** (when `editingAccountId === account.id`): flex-wrap row containing: if emergency fund, the name as plain text (13px, not editable); else a small text input bound to `editingAccountName` (Enter saves); balance input (`w-28`, type text, `inputmode="decimal"`, `$` prefix, Enter saves); if Debt: APR input (`w-20`, placeholder `APR`, `%` suffix) then min payment input (`w-24`, placeholder `Min`, `$` prefix), both Enter-saves; then buttons `Save` (primary, xs -> `updateAccount`) and `Cancel` (ghost, xs -> `cancelEdit`). Validation errors appear via the input components bound to those property names. Order of debt inputs: APR first, then Min. The edit row for a non-emergency-fund row does not show the debt meta line.
- **Add form** (always visible at the bottom of each card; `mt-3 pt-3 border-t`, `flex items-end gap-2`, plus `flex-wrap` for Debt):
  - Name input, id `new-account-name-{category value}`, placeholder `Add :label account` with `:label` = `strtolower($category->label())` -> "Add assets account", "Add investments account", "Add savings account", "Add debt account"; Enter -> `addAccount(cat)`.
  - Balance input `w-28`, text/decimal, `$` prefix, placeholder `Balance`.
  - Debt only: APR input `w-20`, placeholder `APR`, `%` suffix; then Min payment input `w-24`, placeholder `Min`, `$` prefix.
  - Ghost small plus-icon button, `aria-label="Add account"` -> `addAccount(cat)`. All inputs submit on Enter.

**Right column: Retirement Estimator card** (padding 24px 26px):
- Eyebrow: `Retirement Estimator` (letter-spacing 0.13em, `text-vault-textsub`). At its right: when `$proj` is truthy, a ghost icon button `cog-6-tooth` with `aria-label="Adjust assumptions"` that toggles `retirementEditing`.
- When `$proj` (the computed array) is non-null:
  - Italic serif line (13px): `Where you're headed at :age` with `:age` = `$retirementAge` (the PROPERTY, e.g. "Where you're headed at 65").
  - Big number (36px, weight 300, `text-vault-accent`): `${{ format_cents($proj['projected_cents']) }}` then caption `projected balance at retirement` (11px muted).
  - Divider block with five rows (label 11px muted letter-spacing .06em, value font-display 16px weight 300): `Age now` = `current_age`; `Years to retirement` = `years_to_retirement`; `Invested today` = `$` + `format_cents(invested_today)`; `Adding monthly` = `$` + `format_cents(monthly_contribution)`; `Return assumed` (value `text-vault-textsub`) = `{{ rtrim(rtrim(number_format($expectedReturn, 1), '0'), '.') }}%/yr` e.g. 7.0 -> `7%/yr`, 7.5 -> `7.5%/yr`, 10.0 -> `10%/yr`, 0.0 -> `0%/yr`.
  - "Safe withdrawal" callout (rounded-[10px], padding 16px 18px, accent 8% background, accent 25% border): label `SAFE WITHDRAWAL` (typed uppercase in the source string, 10px, weight 600, letter-spacing 0.13em, accent), value `${{ format_cents($proj['safe_monthly_cents']) }}` followed by `<span class="text-vault-muted" style="font-size: 12px;">/mo</span>` (22px, weight 300), then caption `at :rate% withdrawal rate` with `:rate` = `rtrim(rtrim(number_format($withdrawalRate, 1), '0'), '.')` (4.0 -> `at 4% withdrawal rate`; 3.5 -> `at 3.5% withdrawal rate`). A safe amount of 0 displays `$0/mo` here (no hiding).
- When `$proj` is null: text `Set your birthday and retirement age to see a projection.` (13px, `text-vault-textsub`, mt-3).
- Inline editor shown when `$retirementEditing || ! $proj` (so ALWAYS shown while there is no projection, and only after clicking the cog otherwise): a bordered-top block with: date input labeled `Birthday` (`max` = today as `Y-m-d`; `wire:model` + `wire:change="saveRetirementSettings"` so it saves as soon as the control commits); a 3-column grid of number inputs labeled `Retire age` (min 1, max 120), `Return %` (min 0, max 30, step 0.1), `Withdraw %` (min 0, max 30, step 0.1), each `wire:model` + `wire:change="saveRetirementSettings"`. Note the labels on the Net Worth page are "Retire age" / "Withdraw %" (the Dashboard says "Retire Age" / "Withdrawal %").

**Delete confirmation modal** (`flux:modal`, `wire:model.self="confirmingDeleteAccountId"`, `min-w-[22rem]`): eyebrow `Remove account`; title (font-display 22px, weight 300) `Remove this account?`; body `This action cannot be undone.`; buttons: ghost `Cancel` -> `cancelRemoveAccount`; danger `Remove` -> `removeAccount(confirmingDeleteAccountId)` (rendered only while an id is set). The modal opens when `confirmingDeleteAccountId` is non-null (it is an int-or-null bound to the modal, which is Flux's truthy-open pattern; an account with id 0 cannot exist).

### 2.3 `retirementProjection` (verbatim above; stated as steps)

1. Returns null if `dateOfBirth` is falsy or `retirementAge` is falsy (null OR 0).
2. `currentAge = Carbon::parse($dateOfBirth)->age` (whole years elapsed as of NOW in the server timezone; birthday today counts as having had the birthday). If `retirementAge <= currentAge` -> null ("Set your birthday and retirement age to see a projection." appears even though both are set).
3. `investmentBalance = (int) sum(balance)` of accounts in category Investments (all accounts, including ones flagged emergency fund; no subtraction).
4. Current plan = `SpendingPlan::where('is_current', true)->first()?->load('items')`; `monthlyContribution = plan ? plan->categoryTotal(Investments) + (plan->pre_tax_investments ?? 0) : 0` (cents; no current plan -> 0). `categoryTotal(Investments)` is the plain sum of the plan's Investments items (spending-plans reference §3).
5. `yearsToRetirement = retirementAge - currentAge`, `monthsToRetirement = years*12`.
6. `monthlyRate = pow(1 + (expectedReturn ?? 0)/100, 1/12) - 1` (an effective-annual rate converted to a monthly compound rate, NOT annual/12).
7. If `monthlyRate > 0`: `growthFactor = pow(1 + monthlyRate, monthsToRetirement)`; `projectedCents = (int) round(investmentBalance*growthFactor + monthlyContribution*(growthFactor-1)/monthlyRate)` (contributions at END of each month, ordinary annuity). Else (0% return, since expectedReturn min is 0): `projectedCents = investmentBalance + monthlyContribution*monthsToRetirement` (integer).
8. `safeMonthlyCents = withdrawalRate ? (int) round(projectedCents * (withdrawalRate/100) / 12) : 0` (a null or 0.0 rate -> 0).
9. Returns `current_age, years_to_retirement, invested_today, monthly_contribution, projected_cents, safe_monthly_cents`.

Golden values (from the Dashboard tests, same math): invested 5,000,000 cents, contribution 50,000 + 50,000 pre-tax = 100,000, return 7.0, age 30 -> 65 (420 months): `projected = 224524270` cents (`$2,245,243`), `safe = 748414` cents (`$7,484`) at 4%. With return 0.0, invested 0, contribution 100,000 + 50,000 = 150,000 -> 420 months -> 63,000,000 cents (`$630,000`).

---------------------------------------------------------------------------

## 3. DASHBOARD PAGE: route `dashboard` (resources/views/pages/⚡dashboard.blade.php)

Livewire component `pages::dashboard`. Root `<div class="w-full bg-vault-bg text-vault-text">`. Layout in on-screen order:

1. Hero: Your Net Worth (full width, bottom border).
2. Body grid `px-10 py-6 pb-10 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]`:
   - LEFT column: (a) Spending Plan card (or empty state), (b) Rich Life Vision card.
   - RIGHT column (`self-start`): (c) Critical Numbers card (Emergency Fund, Debt Free, Est. at Retirement, optional inline retirement editor), (d) Recent Expenses card.
3. Two modals at the bottom: delete category, delete vision.
4. A `@script` block that wires SortableJS for drag-reorder.

The page does NOT use `<x-page-heading>` and has NO windfall card (test: "dashboard does not show windfall plan card" asserts `assertDontSee('Windfall Plan')`). The windfall state and methods exist in the class (leftover from before the panel moved to the Spending Plans page) and `mount()` still calls `WindfallPlan::instance()` (which creates the default 30/50/10/10 row as a side effect of visiting the dashboard).

### 3.1 Component class (verbatim, lines 1-405: imports, public state, `mount`, every computed property, every action)

```php
<?php

use App\Enums\AccountCategory;
use App\Enums\SpendingCategory;
use App\Models\Expense;
use App\Models\NetWorthAccount;
use App\Models\Profile;
use App\Models\RichLifeVision;
use App\Models\RichLifeVisionCategory;
use App\Models\SpendingPlan;
use App\Models\WindfallPlan;
use App\Services\DebtPayoffCalculator;
use Livewire\Attributes\Computed;
use Livewire\Component;

new class extends Component {
    public bool $visionEditing = false;
    public string $newVisionText = '';
    public ?int $addVisionToCategoryId = null;
    public ?int $editingVisionId = null;
    public string $editingVisionText = '';

    public string $newCategoryName = '';
    public ?int $editingCategoryId = null;
    public string $editingCategoryName = '';

    public ?string $dateOfBirth = null;
    public ?int $retirementAge = null;
    public ?float $expectedReturn = null;
    public ?float $withdrawalRate = null;
    public bool $retirementEditing = false;

    public int $emergencyFundMonths = 6;

    public bool $windfallEditing = false;
    public int $windfallSavings = 0;
    public int $windfallInvestments = 0;
    public int $windfallGuiltFree = 0;
    public int $windfallDebt = 0;

    public ?int $confirmingDeleteCategoryId = null;
    public ?int $confirmingDeleteVisionId = null;

    public function mount(): void
    {
        $profile = Profile::instance();
        $this->dateOfBirth = $profile->date_of_birth?->format('Y-m-d');
        $this->retirementAge = $profile->retirement_age;
        $this->expectedReturn = (float) $profile->expected_return;
        $this->withdrawalRate = (float) $profile->withdrawal_rate;
        $this->emergencyFundMonths = $profile->emergency_fund_months ?? 6;

        $windfall = WindfallPlan::instance();
        $this->windfallSavings = $windfall->savings_percent;
        $this->windfallInvestments = $windfall->investments_percent;
        $this->windfallGuiltFree = $windfall->guilt_free_percent;
        $this->windfallDebt = $windfall->debt_percent;
    }

    #[Computed]
    public function visionCategories()
    {
        return RichLifeVisionCategory::query()
            ->with('visions')
            ->orderBy('sort_order')
            ->orderBy('id')
            ->get();
    }

    #[Computed]
    public function uncategorizedVisions()
    {
        return RichLifeVision::query()
            ->whereNull('rich_life_vision_category_id')
            ->orderBy('sort_order')
            ->orderBy('id')
            ->get();
    }

    public function addCategory(): void
    {
        $this->validate([
            'newCategoryName' => ['required', 'string', 'max:255'],
        ]);

        $nextOrder = RichLifeVisionCategory::query()->max('sort_order') + 1;

        RichLifeVisionCategory::create([
            'name' => $this->newCategoryName,
            'sort_order' => $nextOrder,
        ]);

        $this->newCategoryName = '';
        unset($this->visionCategories);
    }

    public function editCategory(int $categoryId): void
    {
        $category = RichLifeVisionCategory::findOrFail($categoryId);

        $this->editingCategoryId = $categoryId;
        $this->editingCategoryName = $category->name;
    }

    public function updateCategory(): void
    {
        $this->validate([
            'editingCategoryName' => ['required', 'string', 'max:255'],
        ]);

        $category = RichLifeVisionCategory::findOrFail($this->editingCategoryId);
        $category->update(['name' => $this->editingCategoryName]);

        $this->cancelEditCategory();
        unset($this->visionCategories);
    }

    public function cancelEditCategory(): void
    {
        $this->editingCategoryId = null;
        $this->editingCategoryName = '';
    }

    public function confirmRemoveCategory(int $categoryId): void
    {
        $this->confirmingDeleteCategoryId = $categoryId;
    }

    public function cancelRemoveCategory(): void
    {
        $this->confirmingDeleteCategoryId = null;
    }

    public function removeCategory(int $categoryId): void
    {
        $category = RichLifeVisionCategory::findOrFail($categoryId);

        $category->delete();
        $this->confirmingDeleteCategoryId = null;
        unset($this->visionCategories, $this->uncategorizedVisions);
    }

    public function reorderCategories(array $orderedIds): void
    {
        foreach ($orderedIds as $index => $id) {
            RichLifeVisionCategory::where('id', $id)->update(['sort_order' => $index]);
        }

        unset($this->visionCategories);
    }

    public function addVision(?int $categoryId = null): void
    {
        $this->validate([
            'newVisionText' => ['required', 'string', 'max:255'],
        ]);

        $nextOrder = RichLifeVision::query()
            ->where('rich_life_vision_category_id', $categoryId)
            ->max('sort_order') + 1;

        RichLifeVision::create([
            'rich_life_vision_category_id' => $categoryId,
            'text' => $this->newVisionText,
            'sort_order' => $nextOrder,
        ]);

        $this->newVisionText = '';
        $this->addVisionToCategoryId = null;
        unset($this->visionCategories, $this->uncategorizedVisions);
    }

    public function editVision(int $visionId): void
    {
        $vision = RichLifeVision::findOrFail($visionId);

        $this->editingVisionId = $visionId;
        $this->editingVisionText = $vision->text;
    }

    public function updateVision(): void
    {
        $this->validate([
            'editingVisionText' => ['required', 'string', 'max:255'],
        ]);

        $vision = RichLifeVision::findOrFail($this->editingVisionId);

        $vision->update(['text' => $this->editingVisionText]);

        $this->cancelEditVision();
        unset($this->visionCategories, $this->uncategorizedVisions);
    }

    public function cancelEditVision(): void
    {
        $this->editingVisionId = null;
        $this->editingVisionText = '';
    }

    public function confirmRemoveVision(int $visionId): void
    {
        $this->confirmingDeleteVisionId = $visionId;
    }

    public function cancelRemoveVision(): void
    {
        $this->confirmingDeleteVisionId = null;
    }

    public function removeVision(int $visionId): void
    {
        $vision = RichLifeVision::findOrFail($visionId);

        $vision->delete();
        $this->confirmingDeleteVisionId = null;
        unset($this->visionCategories, $this->uncategorizedVisions);
    }

    public function reorderVisions(array $orderedIds): void
    {
        foreach ($orderedIds as $index => $id) {
            RichLifeVision::where('id', $id)->update(['sort_order' => $index]);
        }

        unset($this->visionCategories, $this->uncategorizedVisions);
    }

    #[Computed]
    public function accounts()
    {
        return NetWorthAccount::query()->get();
    }

    #[Computed]
    public function netWorthSummary(): array
    {
        $categories = [];

        foreach (AccountCategory::cases() as $category) {
            $categories[$category->value] = (int) $this->accounts
                ->where('category', $category)
                ->sum('balance');
        }

        $netWorth = $categories[AccountCategory::Assets->value]
            + $categories[AccountCategory::Investments->value]
            + $categories[AccountCategory::Savings->value]
            - $categories[AccountCategory::Debt->value];

        return [
            'categories' => $categories,
            'net_worth' => $netWorth,
        ];
    }

    #[Computed]
    public function currentPlan()
    {
        return SpendingPlan::where('is_current', true)->first()?->load('items');
    }

    #[Computed]
    public function emergencyFund(): ?NetWorthAccount
    {
        return $this->accounts->firstWhere('is_emergency_fund', true);
    }

    #[Computed]
    public function monthlyExpenseTotals(): array
    {
        $start = now()->startOfMonth();
        $end = now()->endOfMonth();

        return Expense::query()
            ->whereNotNull('category')
            ->whereBetween('date', [$start, $end])
            ->selectRaw('category, sum(amount) as total')
            ->groupBy('category')
            ->pluck('total', 'category')
            ->map(fn ($total) => (int) $total)
            ->toArray();
    }

    #[Computed]
    public function uncategorizedExpenseCount(): int
    {
        return Expense::query()->whereNull('category')->count();
    }

    #[Computed]
    public function debtPayoff(): ?array
    {
        $debtAccounts = $this->accounts
            ->where('category', AccountCategory::Debt)
            ->where('balance', '>', 0)
            ->filter(fn ($account) => $account->minimum_payment !== null && $account->interest_rate !== null);

        if ($debtAccounts->isEmpty()) {
            return null;
        }

        $plan = $this->currentPlan;

        $debtPaymentItem = $plan?->items
            ->where('category', SpendingCategory::FixedCosts)
            ->firstWhere('name', 'Debt Payments');

        $totalMonthlyPayment = $debtPaymentItem?->amount ?? 0;

        if ($totalMonthlyPayment <= 0) {
            return ['needs_plan_item' => true];
        }

        $debts = $debtAccounts->map(fn ($account) => [
            'balance' => $account->balance,
            'interest_rate' => (float) $account->interest_rate,
            'minimum_payment' => $account->minimum_payment,
        ]);

        $result = app(DebtPayoffCalculator::class)->calculate($debts, $totalMonthlyPayment);

        if ($result === null) {
            return null;
        }

        $result['total_debt'] = (int) $debtAccounts->sum('balance');
        $result['monthly_payment'] = $totalMonthlyPayment;

        return $result;
    }

    public function updatedEmergencyFundMonths(): void
    {
        $validator = \Illuminate\Support\Facades\Validator::make(
            ['emergencyFundMonths' => $this->emergencyFundMonths],
            ['emergencyFundMonths' => ['required', 'integer', 'min:3', 'max:24']],
        );

        if ($validator->fails()) {
            $this->emergencyFundMonths = Profile::instance()->emergency_fund_months ?? 6;

            return;
        }

        Profile::instance()->update(['emergency_fund_months' => $this->emergencyFundMonths]);
    }

    public function saveRetirementSettings(): void
    {
        $this->validate([
            'dateOfBirth' => ['nullable', 'date', 'before:today'],
            'retirementAge' => ['nullable', 'integer', 'min:1', 'max:120'],
            'expectedReturn' => ['nullable', 'numeric', 'min:0', 'max:30'],
            'withdrawalRate' => ['nullable', 'numeric', 'min:0', 'max:30'],
        ]);

        Profile::instance()->update([
            'date_of_birth' => $this->dateOfBirth,
            'retirement_age' => $this->retirementAge,
            'expected_return' => $this->expectedReturn,
            'withdrawal_rate' => $this->withdrawalRate,
        ]);
    }

    public function saveWindfallPlan(): void
    {
        $this->validate([
            'windfallSavings' => ['required', 'integer', 'min:0', 'max:100'],
            'windfallInvestments' => ['required', 'integer', 'min:0', 'max:100'],
            'windfallGuiltFree' => ['required', 'integer', 'min:0', 'max:100'],
            'windfallDebt' => ['required', 'integer', 'min:0', 'max:100'],
        ]);

        $total = $this->windfallSavings
               + $this->windfallInvestments
               + $this->windfallGuiltFree
               + $this->windfallDebt;

        if ($total !== 100) {
            $this->addError('windfallSavings', 'Splits must add up to 100%.');
            return;
        }

        WindfallPlan::instance()->update([
            'savings_percent' => $this->windfallSavings,
            'investments_percent' => $this->windfallInvestments,
            'guilt_free_percent' => $this->windfallGuiltFree,
            'debt_percent' => $this->windfallDebt,
        ]);

        $this->windfallEditing = false;
        $this->dispatch('windfall-saved');
    }

    public function cancelWindfall(): void
    {
        $plan = WindfallPlan::instance();
        $this->windfallSavings = $plan->savings_percent;
        $this->windfallInvestments = $plan->investments_percent;
        $this->windfallGuiltFree = $plan->guilt_free_percent;
        $this->windfallDebt = $plan->debt_percent;
        $this->windfallEditing = false;
    }
}; ?>
```

Notes on the class:

- **Public state**: `visionEditing` (the "lock", default false = locked/read mode), `newVisionText`, `addVisionToCategoryId` (null = none open; `0` = the "Uncategorized" add input is open; else a category id), `editingVisionId`, `editingVisionText`, `newCategoryName`, `editingCategoryId`, `editingCategoryName`, retirement fields (`dateOfBirth` `Y-m-d` string, `retirementAge`, `expectedReturn`, `withdrawalRate`, `retirementEditing`), `emergencyFundMonths` (int, default 6; mount sets `$profile->emergency_fund_months ?? 6`), the windfall fields (dead on this page), `confirmingDeleteCategoryId`, `confirmingDeleteVisionId`.
- **`netWorthSummary`**: per-category `(int)` sums keyed by enum VALUE (`assets`, `investments`, `savings`, `debt`) and `net_worth = assets + investments + savings - debt` (same as the Net Worth page; the dashboard's `accounts` computed has NO orderBy and is used only for sums and `firstWhere`).
- **`currentPlan`**: first row with `is_current = true` (no ordering; there should be at most one) with `items` loaded; null if none.
- **`emergencyFund`**: `accounts->firstWhere('is_emergency_fund', true)` = first flagged row in unspecified (rowid/insertion) order, or null. Its CATEGORY is irrelevant: any flagged account is used (and it is also counted once in its own category total in the net worth hero).
- **`monthlyExpenseTotals`**: this CALENDAR month (`now()->startOfMonth()` .. `now()->endOfMonth()`, inclusive of the whole last day) sum of `amount` grouped by `category` for expenses with a non-null category; result is `['fixed_costs' => int, ...]` keyed by enum value. Expenses with NULL category are ignored (they are what the "needs categorizing" link counts). `ignored`-category expenses are summed too but the card never displays that category. In the old app the `date` column is a `date` cast stored as `YYYY-MM-DD 00:00:00`, so every day of the month matches; the new app must compare by calendar date (first-of-month <= date <= last-of-month, in the machine's local timezone).
- **`uncategorizedExpenseCount`**: `Expense::whereNull('category')->count()` over ALL time (not just this month).
- **`debtPayoff`**: returns one of `null`, `['needs_plan_item' => true]`, or the calculator result array augmented with `total_debt` and `monthly_payment`. See §4.
- **`updatedEmergencyFundMonths`** (Livewire hook, runs on every change of the property): valid if `required|integer|min:3|max:24`; valid -> `Profile::instance()->update(['emergency_fund_months' => value])`; invalid -> property is silently reset to the saved value (`Profile::instance()->emergency_fund_months ?? 6`), nothing written, no message. So the allowed range is 3-24 inclusive (NOT the design doc's 1-24).
- **Vision/category ordering**: `visionCategories` = categories by `sort_order` asc then `id` asc, each with `visions` eager-loaded (relationship orders `sort_order`, `id`). `uncategorizedVisions` = visions with null category by `sort_order`, `id`.
- **`addCategory`**: validates `newCategoryName` `required|string|max:255`; `nextOrder = max(sort_order) + 1` over ALL categories (`max` of an empty table is null, and `null + 1 = 1`, so the FIRST category gets sort_order 1, not 0; subsequent ones max+1). Name is not trimmed or de-duplicated. Clears the input.
- **`addVision(?int $categoryId)`**: validates `newVisionText` `required|string|max:255`; `nextOrder = max(sort_order) of visions with that SAME category id + 1` (again first one gets 1 because `null + 1 = 1`; for `null` category it uses `where('rich_life_vision_category_id', null)` which Laravel turns into `IS NULL`). Clears `newVisionText` and closes the add input (`addVisionToCategoryId = null`). Note `newVisionText` is a single shared state across all the per-category add inputs.
- **`editCategory/updateCategory/cancelEditCategory`**, **`editVision/updateVision/cancelEditVision`**: same `required|string|max:255` on `editingCategoryName` / `editingVisionText`; update only the name/text.
- **Delete**: `confirmRemoveCategory/removeCategory`, `confirmRemoveVision/removeVision`: confirm sets the id (opens modal); `removeX` does `findOrFail`, deletes, clears the confirming id. Deleting a category nulls its visions' category (DB `nullOnDelete`), they then appear under Uncategorized. Tests call `removeVision` / `removeCategory` directly without confirm.
- **Reordering**: `reorderCategories(array $orderedIds)` and `reorderVisions(array $orderedIds)`: for each `$index => $id`, `UPDATE ... SET sort_order = $index WHERE id = $id` (0-based positions of the posted order, one UPDATE per id, no transaction, no ownership/category check). A vision dragged into another list is NOT re-parented: the JS posts only the ids in the list where the drag ENDED, and the method only rewrites `sort_order`, so `rich_life_vision_category_id` never changes by dragging. (SortableJS `onEnd` fires for the list that owns the sortable instance; since each category's `<ul>` is its own independent sortable with no shared `group`, items cannot be dragged between lists.)
- **Retirement save**: `saveRetirementSettings` is identical to the Net Worth page's (same four rules, same `Profile::instance()->update`).
- **Windfall methods** (`saveWindfallPlan`, `cancelWindfall`, `windfall*` props): unused by the markup; covered by the sibling reference §3 for behavior. They are still tested via this component (see §5).

### 3.2 Hero: "Your Net Worth"

Top `@php` (verbatim, lines 408-413):

```blade
    @php
        $netWorth = $this->netWorthSummary['net_worth'];
        $cats = $this->netWorthSummary['categories'];
        $sumAbs = abs($cats['assets']) + abs($cats['investments']) + abs($cats['savings']) + abs($cats['debt']);
        $plan = $this->currentPlan;
    @endphp
```

Block (gradient background `linear-gradient(160deg, var(--color-vault-card) 0%, var(--color-vault-bg) 80%)`, `px-10 pt-8 pb-7`, bottom border):
- Row 1: eyebrow `Your Net Worth` (letter-spacing 0.16em) on the left; link on the right `Manage accounts →` (11px, `text-vault-muted`, hover accent) to `route('net-worth.index')` (navigated, no reload).
- Row 2: the big number, `text-[52px] leading-none font-display`, red (`text-vault-red`) when `$netWorth < 0` else `text-vault-text`: `{{ $netWorth < 0 ? '-' : '' }}${{ format_cents(abs($netWorth)) }}` (ASCII hyphen). `$0` with no accounts (test asserts `$0`; $500,000 assets - $200,000 debt -> `$300,000`).
- Stacked bar (only if `$sumAbs > 0`; `h-[6px] rounded-[3px] overflow-hidden gap-px`): segments in enum order for categories with `abs(total) > 0`, width `abs/sumAbs*100 %`, `background: vaultColor; opacity: 0.8`. (`$sumAbs` = sum of the four absolute category totals.)
- Legend row (flex-wrap `gap-x-5 gap-y-1.5`): for each of the 4 categories: 6px dot (vaultColor) + label (`__($c->label())`, 11px muted) + amount `${{ format_cents($cats[$c->value]) }}` (11px). Unlike the Net Worth page, here the Debt amount is ALWAYS red (`text-vault-red`, even `$0`) and every other amount is `text-vault-text`; no minus sign.
- Uncategorized-expenses nudge (right side, `ml-auto`, only if `uncategorizedExpenseCount > 0`): link to `route('expenses.index')`, 11px, `text-vault-warm`, a 6px warm dot, text from `trans_choice(':count expense needs categorizing|:count expenses need categorizing', n, ['count' => n])` followed by ` →`: 1 -> `1 expense needs categorizing →`; n != 1 -> `5 expenses need categorizing →` (no thousands separators from trans_choice).

### 3.3 LEFT (a): Spending Plan card

Branch on `$plan = $this->currentPlan`.

**With a current plan.** `@php` (verbatim lines 462-465), then a per-category `@php` (verbatim lines 483-492):

```blade
                @php
                    $gfPercent = $plan->categoryPercent(\App\Enums\SpendingCategory::GuiltFree);
                    $gfHealthy = \App\Enums\SpendingCategory::GuiltFree->isWithinIdeal($gfPercent);
                @endphp
```
```blade
                            @php
                                $total = $plan->categoryTotal($category);
                                $planPercent = $plan->categoryPercent($category);
                                $withinIdeal = $category->isWithinIdeal($planPercent, $gfHealthy);
                                $actualSpent = $this->monthlyExpenseTotals[$category->value] ?? 0;
                                $remaining = $total - $actualSpent;
                                $over = $total > 0 && $actualSpent > $total;
                                $spentPercent = $total > 0 ? min(($actualSpent / $total) * 100, 100) : 0;
                                $color = $category->vaultColor();
                            @endphp
```

Note `$withinIdeal` is computed but NEVER used in the markup (only `$over` and `$planPercent < 0` drive colors); `$gfPercent`/`$gfHealthy` feed only that unused value.

Card (`rounded-xl border bg-vault-card px-[26px] py-[22px]`):
- Header left: eyebrow `Spending Plan — :month` with `:month` = `now()->format('F')` (full English month name, e.g. `Spending Plan — December`; the dash is an EM DASH U+2014 with spaces); below it the plan name (font-display 20px).
- Header right (right-aligned): `${{ format_cents($plan->monthly_income) }}` in italic font-display 22px followed by `<span class="text-[12px] not-italic font-sans text-vault-muted">/mo</span>` (e.g. `$5,000/mo`), and below it a bordered pill link `Edit plan` -> `route('spending-plans.edit', $plan)` (11px, weight 600).
- Body: one row per `SpendingCategory::spendingCases()` (Fixed Costs, Investments, Savings, Guilt-Free; see spending-plans reference §2 for labels/colors):
  - Left of row header: 7px dot in the category `vaultColor`; label (`__($category->label())`, 13px); a percent pill (10px, weight 600, rounded-full) with text `{{ round($planPercent) }}%` (PHP `round()` to an integer of a value that is already rounded to 1 decimal: 38.333 -> 38.3 -> `38%`; 57.5 -> `58%`, half AWAY from zero; negative -12.5 -> `-13%`; the echo of a float with zero fraction prints without decimals; `round(-0.4)` would print `-0`, see edge cases). Pill is red text on 15% red background when `$over || $planPercent < 0`, otherwise `textsub` on 15% textsub.
  - Right of row header, if `$total > 0`: muted `${{ format_cents($actualSpent) }} / ${{ format_cents($total) }}` and then `{{ $over ? '−' : '' }}${{ format_cents(abs($remaining)) }} {{ $over ? __('over') : __('left') }}` (11px; red when over, else accent; MINUS is U+2212). Examples from tests: spent 100000 of 250000 -> `$1,000 / $2,500` then `$1,500 left`; spent 150000 of 100000 -> `−$500 over`; spent 0 -> `$0 / $2,500` then `$2,500 left`. If `$total <= 0`: only `{{ $total < 0 ? '−' : '' }}${{ format_cents(abs($total)) }}` in `text-vault-red` when negative else `text-vault-text` (so a negative Guilt-Free total shows e.g. `−$500` in red, with no "/ spent" or "left"; a $0 total shows `$0`).
  - Progress bar (`h-[5px] rounded-[2.5px] bg-vault-card-bd`): inner width = `$total > 0 ? $spentPercent : min(max($planPercent, 0), 100)` %, where `spentPercent = min(actualSpent/total*100, 100)`; fill color `var(--color-vault-red)` when `$over` else the category color; opacity 0.85; width transition 500ms.
  - Where `$actualSpent` = `monthlyExpenseTotals[$category->value] ?? 0` (this calendar month's categorized expenses; the Fixed Costs TOTAL being compared includes the misc buffer, per the plan math).
  - `$over = $total > 0 && $actualSpent > $total`, `$remaining = $total - $actualSpent`.

**Without a current plan** (dashed border box `rounded-xl border border-dashed p-7 text-center`): eyebrow `Spending Plan`, then:
- If ANY spending plan exists (`SpendingPlan::exists()`): font-display 18px `No current spending plan` and a bordered link button `Choose a Plan` -> `route('spending-plans.dashboard')`.
- Else: `Create your spending plan` and an accent-filled link button `Get Started` -> `route('spending-plans.create')`.

### 3.4 LEFT (b): Rich Life Vision card

Card header: eyebrow `Rich Life Vision` (left); on the right a ghost xs icon button toggling `visionEditing` (`$toggle`): icon `lock-open` and `aria-label="Lock list"` when editing, icon `lock-closed` and `aria-label="Unlock list"` when locked (the default). Below: italic serif 14px line `What you're building toward` (text is `__("What you're building toward")`).

**Read mode (`! $visionEditing`)**, 3 parts that can each render:
1. If any categories exist: 2-column grid (`grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5`) of categories in `visionCategories` order; each shows the category name uppercase (10px, weight 600, tracking 0.1em, accent color; CSS `uppercase`) and its visions in order, each as `—` (muted, `color: var(--color-vault-card-bd)`) + text (12px `textsub`, leading 1.5). Categories with no visions still render their heading.
2. If uncategorized visions exist: a block (`mt-5` if categories exist) with, only when categories ALSO exist, the sub-heading `Uncategorized` (10px, weight 600, uppercase, tracking 0.14em, muted), then each vision the same way.
3. If both lists are empty: italic muted 12px `Unlock to add categories and visions.`

**Edit mode (`$visionEditing`)**:
- A `space-y-3` container `data-sortable-categories`. For each category (`wire:key="category-{id}"`, class `category-item`, `data-category-id`):
  - Header row: if this category is being renamed (`editingCategoryId === id`): a text input bound to `editingCategoryName` (Enter -> `updateCategory`), `Save` (primary xs), `Cancel` (ghost xs). Else: a drag handle (`bars-3` icon, class `category-drag-handle`, grab cursor), name (uppercase 10px accent, flex-1), pencil button `aria-label="Edit category"`, trash button `aria-label="Remove category"` (-> `confirmRemoveCategory`).
  - A `<ul class="space-y-1" data-sortable-visions data-category-id="{id}">` of visions (`li` with `data-vision-id`, `wire:key="vision-{id}"`): editing state = text input `editingVisionText` (Enter -> `updateVision`) + `Save` + `Cancel`; normal state = drag handle (class `drag-handle`), text (12px textsub, flex-1), pencil `aria-label="Edit vision"` (-> `editVision`), trash `aria-label="Remove vision"` (-> `confirmRemoveVision`).
  - Add row per category: when `addVisionToCategoryId === category.id` an input (placeholder `Add a vision...`, bound to `newVisionText`, Enter -> `addVision(id)`, Escape tries to reset `addVisionToCategoryId` to null) plus a ghost small plus button `aria-label="Add vision"`; otherwise a full-width text button `+ Add a vision...` (12px muted) that sets `addVisionToCategoryId` to this category id.
- Uncategorized section: rendered `@if (uncategorizedVisions->isNotEmpty() || $visionEditing)`, which is always true in edit mode (so there is always an Uncategorized list and add button). Heading `Uncategorized` appears only when BOTH uncategorized visions and categories exist. A `<ul data-sortable-visions data-category-id="uncategorized">` with the same item markup. Add control uses `addVisionToCategoryId === 0` as its "open" sentinel: closed state is the button `+ Add a vision...` which sets it to `0`; open state is the input (placeholder `Add a vision...`, Enter -> `addVision(null)`) + plus button `aria-label="Add vision"` (-> `addVision(null)`).
- "Add category" row at the bottom (`mt-4 pt-3 border-t`): input placeholder `Add a category...` (Enter -> `addCategory`) and a ghost small plus button `aria-label="Add category"`.
- Test hooks (exact attribute strings the old tests assert in HTML): locked mode must NOT contain `wire:click="addVision(null)"` or `wire:click="editVision`; unlocked must contain `wire:click="$set('addVisionToCategoryId', 0)"` and `wire:click="editVision`.

**Drag-and-drop (script block, verbatim lines 919-966 summarised)**: SortableJS (`/vendor/sortable.min.js`); one instance on `[data-sortable-categories]` with `handle: '.category-drag-handle'`, `animation: 150`, `ghostClass: 'opacity-30'`, `onEnd` -> `$wire.reorderCategories([...children with data-category-id -> id])`; one instance per `[data-sortable-visions]` list with `handle: '.drag-handle'`, same options, `onEnd` -> `$wire.reorderVisions([...children with data-vision-id -> id])`. A MutationObserver re-runs the init whenever the component DOM changes (instances are cached on `el._sortable`). The posted ids are strings (from `dataset`), cast by PHP when compared.

### 3.5 RIGHT (c): Critical Numbers card

Card (`px-[26px] py-[22px]`), eyebrow `Critical Numbers`, then three sections separated by `h-px bg-vault-card-bd` dividers.

**Emergency Fund section.** `@php` (verbatim lines 709-715):

```blade
                    @php
                        $ef = $this->emergencyFund;
                        $efBal = $ef?->balance ?? 0;
                        $monthlyFixedCosts = $plan ? $plan->categoryTotal(\App\Enums\SpendingCategory::FixedCosts) : 0;
                        $monthsRunway = $monthlyFixedCosts > 0 ? $efBal / $monthlyFixedCosts : null;
                        $efMonths = $this->emergencyFundMonths;
                    @endphp
```

Markup:
- Header row: 6px accent dot + uppercase label `Emergency Fund` (11px, tracking 0.1em, muted); on the right, ONLY when `$monthsRunway !== null` (i.e. a current plan exists with fixed costs total > 0): `{{ number_format($monthsRunway, 1) }} months fixed costs` (11px). Color: `text-vault-red` when `$monthsRunway < ($efMonths / 2)` (strictly less than HALF the target, e.g. below 3.0 for the default 6; at exactly 3.0 it is accent), otherwise `text-vault-accent`. Text examples: `3.0 months fixed costs`, `0.6 months fixed costs`, `0.4 months fixed costs` (2300/5400 = 0.4259 -> "0.4"), `2.0 months fixed costs`. Always one decimal, with thousands separators if >= 1000.
- Second row: left, `${{ format_cents($efBal) }}` (font-display 24px) where `$efBal` = flagged account's balance or 0 when no flagged account (so `$0` is shown when it does not exist). Right (10px muted): `Goal:` then an inline click-to-edit number then `months`. The number is a `<span role="button" tabindex="0" aria-label="Edit emergency fund target in months">` showing `$efMonths` (12px, weight 600, underlined, `cursor-pointer`); clicking it or pressing Enter swaps (Alpine `x-data="{ editing: false }"`) to a `type="number" min="3" max="24"` input (`w-10`, bound `wire:model.live="emergencyFundMonths"`), the input is selected on open; blur or Escape closes it, Enter blurs it. Saving is implicit through the live model + `updatedEmergencyFundMonths` (silent revert when outside 3-24). The static label therefore reads e.g. `Goal: 6 months`. (Tests: `assertSeeInOrder(['Goal:', '6', 'months'])`, and with profile 3 -> `['Goal:', '3', 'months']`.) The words "fixed costs" are NOT in the goal label in the shipped markup; they are only in the runway badge (the design doc said "Goal: N months fixed costs"; shipped copy differs).
- Progress bar, only when `$monthlyFixedCosts > 0`: `h-[4px] rounded-[2px] bg-vault-card-bd`, fill `bg-vault-accent`, opacity 0.85, width `min(100, efBal / (monthlyFixedCosts * efMonths) * 100)` %. (A negative balance gives a negative width; not clamped at 0.)
- With no current plan or plan with zero fixed costs: badge and bar hidden; the balance and editable goal still show (tests: "dashboard hides runway when no current plan exists", "...when plan has no fixed costs", both `assertDontSee('months fixed costs')`).
- `$monthlyFixedCosts` = `categoryTotal(FixedCosts)` INCLUDES the miscellaneous buffer (test: 11000 / (5000 + 10%) = `2.0 months fixed costs`). It is NOT monthly income.

**Debt Free section** (verbatim logic from the template):

```blade
@if ($this->debtPayoff && ! ($this->debtPayoff['needs_plan_item'] ?? false))
    ... divider, <a href="{{ route('debt-payoff.index') }}"> ...
@elseif ($this->debtPayoff && ($this->debtPayoff['needs_plan_item'] ?? false))
    ... divider, <a href="{{ $plan ? route('spending-plans.edit', $plan) : route('spending-plans.dashboard') }}"> ...
@endif
```
- Rendered only when `debtPayoff` is non-null (there is at least one debt account with balance > 0 AND non-null minimum_payment AND non-null interest_rate).
- Payoff state (whole block is a link to `route('debt-payoff.index')`, hover bg): row 1: 6px `bg-vault-warm` dot + uppercase label `Debt Free`; right: `${{ format_cents($this->debtPayoff['total_debt']) }} {{ __('remaining') }}` in red 11px (e.g. `$5,000 remaining`). Row 2: left `{{ $this->debtPayoff['payoff_date']->format('M Y') }}` (font-display 24px, `text-vault-warm`, e.g. `Mar 2029` = PHP `M` short English month + space + 4-digit year), right `on current plan` (10px muted). `payoff_date` is `now() + months_to_payoff months (no overflow)`. `total_debt` is the sum of balances of the ELIGIBLE debt accounts only (those with min payment and APR set), NOT all debt.
- Needs-plan-item state (when the current plan has no fixed-costs item named exactly `Debt Payments`, or its amount is <= 0, or there is no current plan): block links to `route('spending-plans.edit', $plan)` if a current plan exists else to `route('spending-plans.dashboard')`; shows dot + label `Debt Free` and the muted 12px text `Add a "Debt Payments" item to your spending plan to see your payoff date.` (double quotes literally in the text; HTML-escaped in markup as `&quot;`; the test only asserts `assertSee('Debt Payments')`).
- Debt exists but all lack APR/min payment: nothing renders (test "dashboard hides debt payoff when debt accounts lack interest rate" is vacuous; it asserts the string `Debt Payoff`, which this page never contains).

**Est. at Retirement section.** `@php` (verbatim lines 779-800):

```blade
                    @php
                        $investmentBalance = $cats['investments'] ?? 0;
                        $monthlyContribution = $plan
                            ? $plan->categoryTotal(\App\Enums\SpendingCategory::Investments) + ($plan->pre_tax_investments ?? 0)
                            : 0;
                        $currentAge = $dateOfBirth ? \Carbon\Carbon::parse($dateOfBirth)->age : null;
                        $canProject = $currentAge && $retirementAge && $retirementAge > $currentAge;
                        $projectedCents = null;
                        if ($canProject) {
                            $monthsToRetirement = ($retirementAge - $currentAge) * 12;
                            $monthlyRate = pow(1 + $expectedReturn / 100, 1 / 12) - 1;
                            if ($monthlyRate > 0) {
                                $growthFactor = pow(1 + $monthlyRate, $monthsToRetirement);
                                $projectedCents = (int) round(
                                    ($investmentBalance * $growthFactor) + ($monthlyContribution * ($growthFactor - 1) / $monthlyRate)
                                );
                            } else {
                                $projectedCents = $investmentBalance + ($monthlyContribution * $monthsToRetirement);
                            }
                        }
                        $monthlyWithdrawal = $projectedCents && $withdrawalRate ? (int) round($projectedCents * ($withdrawalRate / 100) / 12) : null;
                    @endphp
```

This is the SAME projection as the Net Worth page (see §2.3) but re-implemented inline with these differences:
- `investmentBalance` = `$cats['investments'] ?? 0` (investments total).
- `currentAge` = `dateOfBirth ? Carbon::parse(dob)->age : null`; `canProject = currentAge && retirementAge && retirementAge > currentAge`: a currentAge of `0` (born within the last year) is FALSY, so no projection (the Net Worth page would project for a 0-year-old). `retirementAge` 0/null -> false.
- `monthlyRate = pow(1 + $expectedReturn/100, 1/12) - 1` with NO `?? 0` (null `expectedReturn` is treated as 0 by PHP arithmetic -> rate 0, no error).
- `monthlyWithdrawal = ($projectedCents && $withdrawalRate) ? (int) round(projectedCents * (withdrawalRate/100) / 12) : null`, so a projected 0 or a withdrawal rate of 0/null gives NULL and the `~$X/mo safe` text is hidden (the Net Worth page shows `$0/mo` instead).
- With `canProject`: whole block is a link to `route('net-worth.index')`. Row 1: 6px `bg-vault-blue` dot + uppercase label `Est. at Retirement`; right (only if `$monthlyWithdrawal` truthy): `~${{ format_cents($monthlyWithdrawal) }}/mo {{ __('safe') }}` (11px textsub), e.g. `~$7,484/mo safe`. Row 2: `${{ format_cents($projectedCents) }}` (font-display 24px, accent, e.g. `$2,245,243`), right `at age :age` with the age from `$retirementAge` (`at age 65`).
- Otherwise (non-clickable `py-3.5` block): dot + `Est. at Retirement` and 12px muted `Set your birthday and retirement age below.`

**Inline retirement editor** (inside the card below the sections, `mt-4 pt-4 border-t space-y-3`), shown when `$retirementEditing || ! $dateOfBirth`. IMPORTANT: nothing on the dashboard ever sets `retirementEditing` to true (no toggle button exists here), so on the dashboard the editor is visible ONLY while `dateOfBirth` is empty. Fields: date input label `Birthday` (`max` today), then a 3-col grid: number inputs labeled `Retire Age` (1-120), `Return %` (0-30, step 0.1), `Withdrawal %` (0-30, step 0.1); each `wire:model` with `wire:change="saveRetirementSettings"`. Note capitalization differs from the Net Worth page ("Retire Age" / "Withdrawal %" here vs "Retire age" / "Withdraw %" there). Once a birthday is saved the editor disappears (even if the age fields are not valid for projection) and the user must go to the Net Worth page (cog button) to adjust assumptions.

### 3.6 RIGHT (d): Recent Expenses card

Verbatim query (line 849): `\App\Models\Expense::query()->orderByDesc('date')->orderByDesc('id')->limit(6)->get()` (ALL accounts, ALL categories incl. uncategorized and ignored, newest date first then highest id).
- Header: eyebrow `Recent Expenses`; right link `All →` (11px accent) -> `route('expenses.index')`.
- Empty: `No expenses yet.` (12px muted).
- Rows (dividers `h-px` between): a 28px rounded-md square with the first letter of the merchant (`Str::upper(Str::substr($e->merchant, 0, 1))`, 11px, weight 600). If the expense has a category the square is tinted `color-mix(in srgb, {category vaultColor} 16%, transparent)` with the letter in that vaultColor; if uncategorized the square is `var(--color-vault-card-bd)` with the letter in `var(--color-vault-textsub)`. Beside it: merchant (12px text, truncate) and date `{{ $e->date->format('M j') }}` (10px muted, e.g. `Dec 3`, no year, no leading zero). Right: `${{ format_cents($e->amount, 2) }}` (12px, weight 500) with TWO decimals, e.g. `$1,234.56` (the only 2-decimal amount on these pages). Merchant initial uses multibyte-safe `Str::substr`, `Str::upper` (so `ñ` -> `Ñ`).

### 3.7 Modals

- Delete category (`wire:model.self="confirmingDeleteCategoryId"`): eyebrow `Remove category`, title `Remove this category?`, body `Visions in this category will become uncategorized.`, buttons ghost `Cancel` (-> `cancelRemoveCategory`) and danger `Remove` (-> `removeCategory(id)`, rendered only while an id is set).
- Delete vision (`wire:model.self="confirmingDeleteVisionId"`): eyebrow `Remove item`, title `Remove this item?`, body `This action cannot be undone.`, buttons `Cancel` (-> `cancelRemoveVision`) and `Remove` (-> `removeVision(id)`). (The vision modal says "item", the aria-labels say "vision".)

---------------------------------------------------------------------------
## 4. DebtPayoffCalculator (app/Services/DebtPayoffCalculator.php), VERBATIM

```php
<?php

namespace App\Services;

use Carbon\Carbon;
use Illuminate\Support\Collection;

class DebtPayoffCalculator
{
    public const MAX_MONTHS = 360;

    /**
     * Calculate debt payoff timeline using the specified strategy.
     *
     * @param  Collection<int, array{name?: string, balance: int, interest_rate: float, minimum_payment: int}>  $debts
     * @param  int  $totalMonthlyPaymentCents  Total monthly debt budget from spending plan (cents)
     * @param  string  $strategy  Payoff strategy: 'avalanche' (highest rate first) or 'snowball' (smallest balance first)
     * @param  int  $lumpSumCents  One-time extra payment amount (cents)
     * @param  int  $lumpSumMonth  Month number in which to apply the lump sum
     * @return array{payoff_date: Carbon, months_to_payoff: int, total_interest_paid: int, timeline: array, payoff_order: array}|null
     */
    public function calculate(Collection $debts, int $totalMonthlyPaymentCents, string $strategy = 'avalanche', int $lumpSumCents = 0, int $lumpSumMonth = 1): ?array
    {
        if ($debts->isEmpty() || $totalMonthlyPaymentCents <= 0) {
            return null;
        }

        // Build working array with strategy-based sorting
        $working = $debts
            ->map(fn (array $debt) => [
                'name' => $debt['name'] ?? 'Debt',
                'balance' => (float) $debt['balance'],
                'interest_rate' => (float) $debt['interest_rate'],
                'minimum_payment' => (int) $debt['minimum_payment'],
                'monthly_rate' => ((float) $debt['interest_rate']) / 100 / 12,
            ]);

        // Sort by strategy with tiebreaker:
        // Avalanche: highest interest first, then smallest balance
        // Snowball: smallest balance first, then highest interest
        $working = $working->sort(fn (array $a, array $b) => match ($strategy) {
            'snowball' => $a['balance'] <=> $b['balance'] ?: $b['interest_rate'] <=> $a['interest_rate'],
            default => $b['interest_rate'] <=> $a['interest_rate'] ?: $a['balance'] <=> $b['balance'],
        })->values()->all();

        $totalInterestPaid = 0;
        $months = 0;
        $timeline = [];
        $payoffOrder = [];
        $paidOff = [];

        while ($months < self::MAX_MONTHS) {
            // Check if all debts are paid off
            $totalRemaining = array_sum(array_column($working, 'balance'));
            if ($totalRemaining <= 0) {
                break;
            }

            $months++;

            // Step 1: Accrue interest on each debt
            foreach ($working as &$debt) {
                if ($debt['balance'] <= 0) {
                    continue;
                }

                $interest = $debt['balance'] * $debt['monthly_rate'];
                $debt['balance'] += $interest;
                $totalInterestPaid += $interest;
            }
            unset($debt);

            // Step 2: Apply lump sum in the specified month
            if ($lumpSumCents > 0 && $months === $lumpSumMonth) {
                $remainingLumpSum = $lumpSumCents;
                foreach ($working as &$debt) {
                    if ($debt['balance'] <= 0 || $remainingLumpSum <= 0) {
                        continue;
                    }

                    $extraPayment = min($remainingLumpSum, $debt['balance']);
                    $debt['balance'] -= $extraPayment;
                    $remainingLumpSum -= $extraPayment;
                }
                unset($debt);
            }

            // Step 3: Calculate surplus (total budget minus sum of active minimums)
            $activeMinimums = 0;
            foreach ($working as &$debt) {
                if ($debt['balance'] <= 0) {
                    continue;
                }

                $activeMinimums += $debt['minimum_payment'];
            }
            unset($debt);

            $surplus = max(0, $totalMonthlyPaymentCents - $activeMinimums);

            // Step 4: Apply minimum payments
            foreach ($working as &$debt) {
                if ($debt['balance'] <= 0) {
                    continue;
                }

                $payment = min($debt['minimum_payment'], $debt['balance']);
                $debt['balance'] -= $payment;
            }
            unset($debt);

            // Step 5: Apply surplus to target debt (first in sorted order)
            foreach ($working as &$debt) {
                if ($debt['balance'] <= 0 || $surplus <= 0) {
                    continue;
                }

                $extraPayment = min($surplus, $debt['balance']);
                $debt['balance'] -= $extraPayment;
                $surplus -= $extraPayment;
            }
            unset($debt);

            // Step 6: Record timeline data
            $monthBalances = [];
            foreach ($working as $debt) {
                $monthBalances[$debt['name']] = max(0, (int) round($debt['balance']));
            }

            foreach ($working as $debt) {
                if ($debt['balance'] <= 0 && ! isset($paidOff[$debt['name']])) {
                    $paidOff[$debt['name']] = true;
                    $payoffOrder[] = ['name' => $debt['name'], 'paid_off_month' => $months];
                }
            }

            $timeline[] = [
                'month' => $months,
                'balances' => $monthBalances,
                'interest' => (int) round($totalInterestPaid),
            ];
        }

        return [
            'payoff_date' => Carbon::now()->addMonthsNoOverflow($months),
            'months_to_payoff' => $months,
            'total_interest_paid' => (int) round($totalInterestPaid),
            'timeline' => $timeline,
            'payoff_order' => $payoffOrder,
        ];
    }
}
```

### How the Dashboard calls it (`debtPayoff()` verbatim, from the class above; shown again for convenience)

```php
    #[Computed]
    public function debtPayoff(): ?array
    {
        $debtAccounts = $this->accounts
            ->where('category', AccountCategory::Debt)
            ->where('balance', '>', 0)
            ->filter(fn ($account) => $account->minimum_payment !== null && $account->interest_rate !== null);

        if ($debtAccounts->isEmpty()) {
            return null;
        }

        $plan = $this->currentPlan;

        $debtPaymentItem = $plan?->items
            ->where('category', SpendingCategory::FixedCosts)
            ->firstWhere('name', 'Debt Payments');

        $totalMonthlyPayment = $debtPaymentItem?->amount ?? 0;

        if ($totalMonthlyPayment <= 0) {
            return ['needs_plan_item' => true];
        }

        $debts = $debtAccounts->map(fn ($account) => [
            'balance' => $account->balance,
            'interest_rate' => (float) $account->interest_rate,
            'minimum_payment' => $account->minimum_payment,
        ]);

        $result = app(DebtPayoffCalculator::class)->calculate($debts, $totalMonthlyPayment);

        if ($result === null) {
            return null;
        }

        $result['total_debt'] = (int) $debtAccounts->sum('balance');
        $result['monthly_payment'] = $totalMonthlyPayment;

        return $result;
    }
```

Facts about the call:
- Eligible debts: category Debt AND `balance > 0` AND `minimum_payment !== null` AND `interest_rate !== null`. A debt with APR 0.00 (string "0.00", not null) IS eligible; a debt with minimum payment 0 IS eligible.
- Total payment: `totalMonthlyPayment` = `amount` of the FIRST item of the current plan with `category === FixedCosts` AND `name === 'Debt Payments'` (exact, case-sensitive, via `firstWhere('name', 'Debt Payments')`). Missing item, no current plan, or amount <= 0 -> returns `['needs_plan_item' => true]` (card shows the add-item prompt).
- The mapped rows have NO `name` key, so inside the calculator EVERY debt is named `'Debt'` (see edge case in §6): `timeline` balances and `payoff_order` collapse by that single key, but `months_to_payoff` and `payoff_date` (the only values the dashboard reads, plus `total_debt`) are unaffected because the loop's stop condition sums actual balances.
- Strategy is the default 'avalanche', no lump sum.
- `(float) $account->interest_rate` converts the decimal string ("24.99") to a float; `balance` and `minimum_payment` are integer cents passed through.
- `calculate()` returns null only when the debts collection is empty or `totalMonthlyPaymentCents <= 0`, both excluded earlier, so `if ($result === null) return null;` is unreachable in practice.
- The calculator caps at `MAX_MONTHS = 360`, so an unpayable debt (total payment below monthly interest) still renders `payoff_date` = now + 360 months (30 years), e.g. a date 30 years out, with no "never" state.
- `payoff_date->format('M Y')` uses the machine's current date (`Carbon::now()` at render time, server timezone), so the shown month changes over time; tests can't pin it.

---------------------------------------------------------------------------

## 5. TESTS (the behavioral spec; Pest + Livewire; all four files except the calculator use `RefreshDatabase`)

IMPORTANT test-environment fact: `RefreshDatabase` runs all migrations, so EVERY test (Net Worth and Dashboard) starts with the seeded default row `Emergency Fund` (savings, balance 0, is_emergency_fund true). Several tests rely on it (`NetWorthAccount::where('is_emergency_fund', true)->update([...])`), and the tests that create a second flagged account via factory therefore have TWO flagged rows (the dashboard uses the first one by default row order, i.e. the seeded one: see §6 item 21). `NetWorthAccountFactory` defaults: random category from the 4, random name, balance 100,000-50,000,000, `sort_order` 0; `->debt()` sets category Debt, `minimum_payment` random 2500-50000, `interest_rate` random float 3-29.99; `->emergencyFund()` sets savings / "Emergency Fund" / flag true.

### 5.1 tests/Feature/NetWorth/ManageNetWorthAccountsTest.php (18 tests; component `pages::net-worth.index`)

1. `net worth page is accessible`: GET `route('net-worth.index')` -> 200.
2. `user can add an account`: `newAccountNames.assets='House'`, `newAccountBalances.assets='250000.00'`, `addAccount('assets')`, no errors; the non-emergency-fund account has name `House`, balance `25000000`, category `AccountCategory::Assets`.
3. `balance is stored as cents`: savings account named "Emergency Fund" (a normal row, flag false) with balance `'1500.50'` -> stored `150050`.
4. `name is required`: empty name + `'100.00'` -> error `required` on `newAccountNames.assets`.
5. `account balance is required`: name 'House', balance '' -> error `required` on `newAccountBalances.assets`.
6. `user can edit an account`: factory account (name 'Old Name', balance 100000); `editAccount(id)`, set `editingAccountName='New Name'`, `editingAccountBalance='2000.00'`, `updateAccount` -> no errors; name 'New Name', balance 200000.
7. `user can remove an account`: `removeAccount(id)` on a factory account (no confirm step) -> no errors, row gone.
8. `user can cancel editing`: `editAccount` sets `editingAccountId` = id; `cancelEdit` sets it null; name stays 'Original'.
9. `update account rejects empty name`: name '' + balance '2000.00' -> error `required` on `editingAccountName`; DB name still 'Original'.
10. `update account rejects invalid balance`: balance '0' -> error `min` on `editingAccountBalance`.
11. `emergency fund cannot be deleted`: flagged factory account; `removeAccount(id)` -> HTTP status 422; row still exists.
12. `emergency fund name cannot be changed`: flagged account (balance 0); edit with name 'Renamed' + balance '5000.00' -> no errors; name stays 'Emergency Fund', balance `500000`.
13. `emergency fund balance can be updated`: edit balance '10000.00' only (name left as loaded) -> balance `1000000`.
14. `inputs are cleared after adding an account`: debt add with name 'Student Loan', balance '50000.00'; afterwards `newAccountNames.debt === ''` and `newAccountBalances.debt === ''`.
15. `user can add a debt account with minimum payment and interest rate`: name 'Credit Card', balance '5000.00', min '150.00', rate '24.99' -> category Debt, balance `500000`, minimum_payment `15000`, `interest_rate` toBe string `'24.99'`.
16. `user can edit debt account minimum payment and interest rate`: factory debt (balance 2000000, min 20000, rate 6.50); after `editAccount`: `editingMinPayment === '200.00'`, `editingInterestRate === '6.50'`; set min '250.00', rate '5.25', `updateAccount` -> minimum_payment `25000`, interest_rate `'5.25'`.
17. `interest rate must be between 0 and 100`: debt add with rate '150' -> error `max` on `newAccountInterestRates.debt`.
18. `debt fields are optional when adding a debt account`: 'Mortgage', '200000.00', no min/rate -> no errors; `minimum_payment` null and `interest_rate` null.

### 5.2 tests/Feature/NetWorth/NetWorthCalculationTest.php (4 tests)

1. `net worth is calculated as assets + investments + savings - debt`: 500,000 / 100,000 / 20,000 / 300,000 dollars (in cents) -> computed `netWorth === 32000000`.
2. `net worth can be negative`: assets 1000000 cents, debt 5000000 -> `-4000000`.
3. `net worth is zero with no accounts`: `netWorth === 0` (the seeded Emergency Fund has balance 0).
4. `category total sums accounts in that category`: two assets accounts 30000000 + 20000000; `call('categoryTotal', AccountCategory::Assets)` is not null; page `assertSee('$500,000')`.

### 5.3 tests/Feature/DebtPayoffCalculatorTest.php (22 tests; plain `new DebtPayoffCalculator`, NO RefreshDatabase; debts are `collect([...])` of arrays; "total payment" below means the `$totalMonthlyPaymentCents` argument)

1. `calculates payoff date for a single debt`: balance 1,000,000, 20.0%, min 50,000, total payment 50,000 -> result not null; `months_to_payoff` > 0 and < 30; `total_interest_paid` > 0; `payoff_date` instanceof `Carbon\Carbon`.
2. `avalanche method pays highest rate first`: 500,000 @25% (min 10,000) + 500,000 @5% (min 10,000), total payment 60,000 -> not null; months > 0 and < 24.
3. `freed minimum payment rolls into next debt`: 1,000,000 @15% min 20,000 + 100,000 @10% min 20,000; total payment 50,000 vs 40,000 (minimums only) -> months with 50,000 < months with 40,000.
4. `returns null when no debts exist`: `calculate(collect(), 50000)` -> null.
5. `returns null when monthly payment is zero`: total payment 0 -> null.
6. `handles zero interest rate debt`: 500,000 @0.0, min 20,000, total payment 20,000 -> `months_to_payoff` toBe `25` and `total_interest_paid` toBe `0`.
7. `snowball method pays smallest balance first`: 'Big Loan' 800,000 @25 min 10,000, 'Small Loan' 200,000 @5 min 10,000, total payment 60,000, strategy snowball -> snowball `total_interest_paid` is greater than avalanche's.
8. `caps at maximum months to prevent infinite loop`: 100,000,000 @25 min 100, total payment 100 -> `months_to_payoff` toBe `DebtPayoffCalculator::MAX_MONTHS` (360).
9. `returns monthly timeline data`: 'Credit Card' 500,000 @20 min 20,000, total payment 20,000 -> `timeline` is a non-empty array; `timeline[0]` has keys `month`, `balances`, `interest`; `month === 1`; `balances` has key 'Credit Card' and its value < 500000; `interest` > 0.
10. `returns payoff order tracking`: 'Small Debt' 100,000 @10 min 10,000, 'Big Debt' 500,000 @15 min 10,000, total payment 50,000 -> `payoff_order` has 2 entries, entry 0 has keys `name`, `paid_off_month` (> 0), and `payoff_order[0].paid_off_month < payoff_order[1].paid_off_month`.
11. `timeline balances reach zero at payoff`: 'Loan' 500,000 @10 min 20,000, total payment 20,000 -> last timeline entry `balances['Loan'] === 0`.
12. `lump sum payment reduces payoff time`: 'Car Loan' 1,000,000 @10 min 20,000, total payment 30,000; with lump 500,000 at month 1 vs without -> fewer months AND less total interest.
13. `lump sum applied in correct month`: 'Loan' 1,000,000 @10 min 20,000, total payment 20,000, lump 500,000 month 3 -> `timeline[1].balances.Loan - timeline[2].balances.Loan` > 400000.
14. `handles debt with zero minimum payment`: 'Interest-Free Loan' 500,000 @0.0 min 0, total payment 25,000 -> months `20`, interest `0`.
15. `handles debt with zero interest rate and zero minimum payment`: 'Family Loan' 100,000 @0 min 0, total payment 50,000 -> months `2`, interest `0`.
16. `snowball payoff order targets smallest balance first`: 'Large' 1,000,000 @25 min 10,000; 'Small' 100,000 @5 min 5,000; 'Medium' 300,000 @15 min 10,000; total payment 80,000, snowball -> `payoff_order` names in order `Small`, `Medium`, `Large`.
17. `lump sum works with snowball strategy`: 'Big Debt' 800,000 @20 min 10,000, 'Small Debt' 200,000 @5 min 10,000, total payment 50,000, snowball; lump 300,000 month 1 vs none -> fewer months and less interest.
18. `returns null when monthly payment is negative`: total payment -100 -> null.
19. `debts with same interest rate are both paid off`: 'Loan A' 300,000 @15 min 10,000, 'Loan B' 500,000 @15 min 10,000, total payment 50,000 -> `payoff_order` count 2; last timeline entry balances for both `=== 0`.
20. `timeline length matches months to payoff`: 'Loan' 500,000 @10 min 20,000, total payment 20,000 -> `count(timeline) === months_to_payoff`.
21. `lump sum larger than total debt pays off immediately`: 'Small Debt' 500,000 @10 min 10,000, total payment 10,000, lump 5,000,000 month 1 -> `months_to_payoff === 1`.
22. `single debt has one entry in payoff order`: 'Only Debt' 300,000 @12 min 15,000, total payment 15,000 -> `payoff_order` count 1; its name 'Only Debt'.

(No test pins `total_interest_paid` to an exact number or a payoff month other than 25, 20, 2, 1, 360: a port should additionally be diffed against PHP-generated goldens per the repo's `scripts/parity` approach.)

### 5.4 tests/Feature/DashboardTest.php (59 tests; component `pages::dashboard` unless noted)

Net worth hero
1. `dashboard is accessible`: GET `route('dashboard')` -> 200.
2. `dashboard displays net worth`: assets 50,000,000 and debt 20,000,000 cents -> sees `Net Worth`, `$300,000`, `Assets`, `Debt`.
3. `dashboard shows zero net worth with no accounts`: sees `$0`.
4. `dashboard has manage accounts link`: HTML contains `route('net-worth.index')`.

Spending plan card
5. `dashboard shows current spending plan`: current plan 'My Active Plan' income 500000 + fixed item 250000 -> sees `Spending Plan` and `Fixed Costs`.
6. `dashboard shows create prompt when no plans exist`: sees `Create your spending plan`, `Get Started`.
7. `dashboard shows choose prompt when plans exist but none is current`: one non-current plan -> sees `No current spending plan`, `Choose a Plan`.
8. `dashboard shows negative guilt-free spending in red`: income 500000; items 300000 / 150000 / 100000 (fixed / investments / savings) -> sees `Guilt-Free` and HTML contains `text-vault-red`.
9. `dashboard renders with zero monthly income plan`: current plan income 0 -> OK, sees `Spending Plan` and `0%`.
10. `dashboard shows rounded percentages`: income 300000, misc 15%, fixed item 100000 (1,150/3,000 = 38.33%) -> sees `38%`.
11. `dashboard does not show non-current plans`: only a non-current plan named 'Not Current Plan' -> does NOT see that name; sees `No current spending plan`.

Emergency fund
12. `dashboard shows emergency fund card`: flagged factory account 'Emergency Fund', savings, balance 1500000 -> sees `Emergency Fund`, `$15,000`. Caution: the seeded flagged row (balance 0) also exists, so the card would show the FIRST flagged row (likely the seeded `$0`); the test still passes because the Savings legend entry in the hero is also `$15,000` (0 + 1,500,000). The assertion does not prove which flagged account the card uses (see §6 item 21).
13. `dashboard shows emergency fund coverage months based on fixed costs`: seeded EF balance updated to 1500000; plan income 1000000, misc 0, fixed item 500000 -> sees `Emergency Fund`, `3.0 months fixed costs`, and in order `Goal:`, `6`, `months`.
14. `dashboard hides emergency fund runway when plan has no fixed costs`: EF 1500000, plan with no items, misc 0 -> sees `Emergency Fund`; does not see `months fixed costs`.
15. `dashboard emergency fund balance reflects only the dedicated fund`: seeded EF 1500000 + another plain savings account 500000 -> sees `Emergency Fund`, `$15,000`.
16. `dashboard shows months runway when emergency fund covers less than 2 months`: EF 300000, fixed item 500000, misc 0 -> sees `0.6 months fixed costs` (name says "less than 2 months" but the red threshold is `efMonths / 2`; the test asserts only the text).
17. `emergency fund runway uses one decimal even when small`: EF 230000, fixed item 540000 -> sees `0.4 months fixed costs`.
18. `dashboard hides runway when no current plan exists`: flagged factory account 1000000, no plan -> sees `Emergency Fund`; does not see `months fixed costs`.
19. `dashboard runway includes fixed-costs misc percentage`: EF 1100000; fixed item 500000 with misc 10% (5,500) -> sees `2.0 months fixed costs`.
20. `emergency fund target defaults to 6 months`: `Profile::instance()->emergency_fund_months` toBe int `6`.
21. `dashboard hydrates emergency fund target from profile`: profile 9 -> `assertSet('emergencyFundMonths', 9)`.
22. `user can customize emergency fund target months`: EF 600000, fixed item 200000, misc 0, profile months 3 -> sees `3.0 months fixed costs` and in order `Goal:`, `3`, `months`.
23. `user can save emergency fund target via livewire`: initial 6; `set('emergencyFundMonths', 9)` -> `Profile::instance()->fresh()->emergency_fund_months` toBe `9`.
24. `out-of-range emergency fund target reverts to saved value` (dataset: below minimum = 2, zero = 0, above maximum = 25): profile 6; setting the invalid value leaves `emergencyFundMonths` at `6` and the DB value `6`.

Rich Life Vision
25. `user can add a vision item`: `newVisionText='Travel the world'`, `addVision` -> no errors, `newVisionText === ''`; first vision text 'Travel the world'.
26. `vision text is required`: '' -> error `required` on `newVisionText`.
27. `user can edit a vision item`: `editVision(id)`, set `editingVisionText='Updated vision'`, `updateVision` -> text 'Updated vision'.
28. `user can remove a vision item`: `removeVision(id)` -> row gone.
29. `user can reorder vision items`: a(0), b(1), c(2); `reorderVisions([c, a, b])` -> sort_order c=0, a=1, b=2.
30. `dashboard displays vision items`: sees `Rich Life Vision` and 'Own a beach house'.
31. `vision list is locked by default and hides editing controls`: `visionEditing === false`; sees 'My vision'; HTML does NOT contain `wire:click="addVision(null)"` nor `wire:click="editVision`.
32. `unlocking vision list shows editing controls`: `toggle('visionEditing')` -> true; HTML contains `wire:click="$set('addVisionToCategoryId', 0)"` and `wire:click="editVision`.

Retirement
33. `dashboard shows retirement projection with known values`: profile DOB = now - 30 years, retire 65, return 7.0, withdrawal 4.0; investments account 5000000; current plan income 500000 with pre_tax_investments 50000 and an Investments item 50000 -> sees `Est. at Retirement`, `$2,245,243`, `at age 65`, `$7,484`.
34. `dashboard shows retirement card without projection when birthday not set`: sees `Est. at Retirement`, `Birthday`, `Set your birthday and retirement age below.`
35. `user can save retirement settings from dashboard`: set DOB '1998-06-15', age 60, return 8.0, withdrawal 3.5; `saveRetirementSettings` -> no errors (nothing else asserted).
36. `retirement projection includes pre-tax investments`: DOB now - 30 years, retire 65, return 0.0, withdrawal 4.0; investments account balance 0; plan pre-tax 100000 + Investments item 50000 -> sees `$630,000` (150,000 x 420).

Planned vs actual
37. `dashboard shows actual spending vs planned for current month`: Fixed item 250000 (misc 0); an expense category fixed_costs amount 100000 dated `now()` -> in order `$1,000 / $2,500`, `$1,500 left`.
38. `dashboard shows over spending in current month`: item 100000; expense 150000 -> in order `$500`, `over`.
39. `dashboard excludes expenses from other months`: item 250000; expense 200000 dated `now()->subMonth()` -> in order `$0 / $2,500`, `$2,500 left`.

Vision categories
40. `user can add a vision category`: 'Health & Wellness' -> no errors; input cleared; first category named so.
41. `category name is required`: '' -> `required` error on `newCategoryName`.
42. `user can edit a vision category`: rename 'Old Name' -> 'New Name' via `editCategory` + `updateCategory`.
43. `user can remove a vision category and visions become uncategorized`: `removeCategory(id)` -> category gone; the vision's `rich_life_vision_category_id` null.
44. `user can reorder vision categories`: `reorderCategories([c, a, b])` -> c=0, a=1, b=2.
45. `user can add a vision to a specific category`: `addVision(categoryId)` with text 'Stay active' -> vision has that category id.
46. `user can add an uncategorized vision`: `addVision(null)` -> category id null.
47. `visions are grouped by category on display`: category 'Travel & Experiences' with 'Visit Japan' plus an uncategorized 'Uncategorized vision' -> all three strings visible (HTML-escaped `&amp;` does not break `assertSee`).
48. `deleting a category uncategorizes its visions`: model-level `$category->delete()` -> both visions' category id null (verifies the FK `nullOnDelete`).

Debt payoff card
49. `dashboard shows debt payoff card when debts and plan item exist`: debt 'Credit Card' 500000, min 15000, APR 20.0; plan with FixedCosts item named 'Debt Payments' amount 50000 -> sees `Debt Free`, `$5,000`, `on current plan`.
50. `dashboard hides debt free card when no debts`: does not see `Debt Free`.
51. `dashboard shows prompt when debts exist but no plan item`: debt 'Student Loan' 2000000/20000/6.5 and a current plan with no Debt Payments item -> sees `Debt Free`, `Debt Payments`.
52. `dashboard hides debt payoff when debt accounts lack interest rate`: debt with null min and null APR -> does not see `Debt Payoff` (vacuous, see above).

Windfall (state/methods still on the dashboard component)
53. `windfall plan instance creates a single row with defaults`: `WindfallPlan::instance()` -> 30 / 50 / 10 / 10 (ints), count 1; calling again keeps count 1.
54. `dashboard does not show windfall plan card`: does not see `Windfall Plan`.
55. `dashboard hydrates windfall properties from saved plan`: after updating the row to 25/40/20/15, `windfallSavings` 25, `windfallInvestments` 40, `windfallGuiltFree` 20, `windfallDebt` 15.
56. `user can save valid windfall plan splits`: `windfallEditing=true`; 20/60/15/5; `saveWindfallPlan` -> no errors; `windfallEditing === false`; event `windfall-saved` dispatched; DB row 20/60/15/5.
57. `windfall splits must add up to 100`: 30 x 4 = 120 -> error on `windfallSavings`; `windfallEditing` stays true; DB `savings_percent` still 30.
58. `windfall split values must be between 0 and 100` (dataset over the four fields): setting a field to 150 -> `saveWindfallPlan` yields error rule `max` on that field.
59. `cancelling windfall edit reverts properties to saved values`: DB 25/40/20/15; props set to 99/1/0/0 then `cancelWindfall` -> props back to 25/40/20/15 and `windfallEditing === false`.

---------------------------------------------------------------------------

## 6. SURPRISING / EDGE CASES

Numbers and rounding
1. PHP `round()` rounds half AWAY from zero (JS `Math.round` rounds half toward +infinity: `Math.round(-2.5) === -2`, PHP gives -3). Every `(int) round(x * 100)` (dollars to cents), `(int) round(projected)`, `(int) round(... * withdrawalRate / 100 / 12)`, `round($planPercent)` and every `number_format` (half away from zero) needs a PHP-compatible helper. `format_cents(150)` is `"2"` and `format_cents(-150)` is `"-2"`.
2. Dollars-to-cents is a FLOAT multiply on a numeric string then round: `"0.014"` becomes 1 cent (passes `min:0.01`), `"19.99"` becomes 1999, `"1e3"` is a valid `numeric` and becomes 100000 cents, `".5"` and `"+5"` are valid, `"5k"`, `"€5"`, `"(500)"` fail `numeric`. Only `,`, `$` and plain spaces are stripped by `sanitize_money_input`. Interest rate and APR inputs are NOT sanitized at all.
3. `round($planPercent)` on the dashboard prints PHP's float string: whole numbers print without decimals, but a value between -0.5 and 0 prints `-0%` (PHP `echo round(-0.4)` gives `-0`). `$planPercent` itself is already rounded to 1 decimal by `categoryPercent` (spending-plans reference §3), so `round()` is a second rounding: 57.45 -> 57.5 (stored) -> 58%.
4. Runway: `number_format($efBal / $monthlyFixedCosts, 1)` is float division then 1-decimal half-away rounding (0.4259 -> "0.4", 0.05 -> "0.1"; beware JS `toFixed` which is not half-away for binary-inexact values). Integer vs float: `$efBal` and `$monthlyFixedCosts` are ints but `/` yields a float in PHP, so no integer-division trap, but ensure the port does not floor.
5. The runway badge turns red only when `monthsRunway < efMonths / 2` (strict; `efMonths / 2` is a float, e.g. 4.5 for 9 months). Test name "covers less than 2 months" is stale: the test only checks the text `0.6 months fixed costs`.
6. The emergency-fund progress bar width is `min(100, efBal / (monthlyFixedCosts * efMonths) * 100)` with NO lower clamp: a negative balance yields a negative width percentage (invalid CSS, rendered as no bar). Hidden entirely when `monthlyFixedCosts` is 0 (no plan or no fixed items), in which case there is also no badge.

Retirement and dates
7. Age = Carbon `->age` = whole years between date-of-birth (start of day) and NOW, so the projection and "Age now" change over time and on the user's birthday; tests build the birthday as `now()->subYears(30)`. Port with local-timezone calendar math (a birthday today counts as having had it). A date-of-birth in the future or today is rejected by `before:today` on save, but an imported profile could contain it (the import rule is only `date_format:Y-m-d`); then `age` would be negative/0.
8. The monthly rate is `(1 + annual%/100)^(1/12) - 1` (effective-annual converted), NOT `annual/12`; contributions are END-of-month annuity payments; and the zero-rate branch is a plain multiplication so `0%` return gives an exact integer. Golden: 5,000,000 start + 100,000/mo, 7%, 420 months => 224,524,270 cents; safe 4%/12 => 748,414 cents. Verify `Math.pow` against PHP `pow` for last-ulp differences (the results are rounded to cents so it rarely matters, but check goldens).
9. THE TWO PAGES DISAGREE on edge conditions (same formula, different guards): Net Worth page returns null when `! dateOfBirth || ! retirementAge`, projects for age 0, and ALWAYS shows `Safe withdrawal` (`$0/mo` if the rate is 0/null); Dashboard needs `currentAge` truthy (age 0 => "Set your birthday..." text), and hides the `~$X/mo safe` text when projected cents is 0 or withdrawal rate is falsy. Also the Dashboard's `monthlyRate` has no `?? 0` guard (null return behaves as 0 anyway).
10. On the Net Worth page the card text `Set your birthday and retirement age to see a projection.` also shows when both ARE set but `retirementAge <= currentAge`; on the Dashboard `Set your birthday and retirement age below.` shows in that same case but the inline editor is hidden when a birthday exists, leaving no fix-it control on the dashboard (the Net Worth cog button is the only way to reopen the editor; the cog only renders when a projection exists, but with no projection the editor is shown automatically there).
11. `mount()` casts with `(float)`, so a NULL `expected_return` or `withdrawal_rate` in the DB becomes `0.0` in the component; the next save of ANY retirement field then writes 0.0 over those NULLs (data change as a side effect of editing the birthday). `retirement_age` stays NULL (`?int`). `number_format($expectedReturn, 1)` on a user-cleared (null) input is a PHP deprecation that yields "0.0".
12. Percent display strings: `rtrim(rtrim(number_format($x, 1), '0'), '.')`: 7.0 -> "7", 7.5 -> "7.5", 10.0 -> "10", 0.0 -> "0", 30.0 -> "30". (Careful: rtrim of "10.0" with '0' gives "10." then "." removed: "10"; a naive port that strips all trailing zeros of "100" style numbers would be wrong, but a 1-decimal string always contains a ".", so the first rtrim stops at the dot.)

Accounts and net worth
13. Ordering ties: UI-created accounts always get `sort_order` 0, the seeded Emergency Fund is 0 too, so a category's list is effectively alphabetical by `name` using SQLite BINARY collation (uppercase before lowercase: "Zebra" sorts before "apple"), with no id tiebreak. Imported backups may carry other `sort_order` values and those take precedence. The Dashboard's accounts query is unordered (only used for sums and the emergency-fund lookup).
14. Three different "negative" renderings: (a) net worth numbers use ASCII hyphen `-` before the `$` (`-$40,000`); (b) the Debt CATEGORY TOTAL on the Net Worth page and the plan card's over/negative values use U+2212 `−` before the `$` (`−$300,000`, `−$500 over`); (c) Debt legend entries and Debt account rows have no sign at all, just red. Colors: Net Worth legend red only when debt total > 0; Dashboard hero legend Debt is ALWAYS red even at `$0`; Net Worth account rows in the Debt category are always red.
15. Stacked bars use absolute values: Debt contributes a segment proportional to `abs(debt)` even though it is subtracted; segments with 0 width are skipped; with all-zero totals no bar. Net Worth page bar is 8px high gap 2px opacity .85 radius 3px; Dashboard bar is 6px, `gap-px`, opacity .8, hidden when `sumAbs == 0`.
16. The UI cannot create zero or negative balances (`min:0.01`); a 0 APR and a 0 minimum payment ARE allowed (`min:0`). An imported file can contain balance 0 or negative (`integer` only) and a flagged emergency fund of any category; editing such an account is blocked until the balance is >= 0.01. `format_cents(-50000)` is `"-500"`, so a negative balance displays `$-500` (sign after the `$`).
17. Debt meta quirk: `interest_rate` is a string cast; `"0.00"` is truthy in PHP, so a 0% loan shows `0.00% APR` while `minimum_payment` 0 hides the min text. APR text is the raw 2-decimal string (`6.50% APR`, `24.99% APR`), minimum payment is whole dollars with half-up rounding (`$151/mo min` for 15050 cents).
18. Debt APR stored as `decimal(5,2)`; in SQLite the column has numeric affinity and the model cast formats reads to 2 decimals. An input like `5.555` is accepted by validation (`numeric`, max 100); reading it back goes through the `decimal:2` cast (half-up at 2 decimals).
19. `addAccount` validates BEFORE it checks the category value; `name` is saved untrimmed (leading/trailing spaces preserved; `max:255` is characters, not bytes); the shared input-clearing also resets the debt arrays for non-debt categories; the optional-field blank check is `!== ''` (so the string `"0"` min payment stores 0 and `"0"` APR stores `0.00`).
20. Emergency fund rules: it can be edited (balance only) and never renamed or deleted. The UI offers no way to set or clear the `is_emergency_fund` flag and no way to change an account's category. `removeAccount` aborts with HTTP 422 (the test asserts status 422); `confirmRemoveAccount` silently does nothing (no error). The renamed-EF test still passes validation because the (unrendered) name field's state is validated but its value is ignored on write. The delete modal can only be reached through `confirmRemoveAccount`, but `removeAccount` itself has no confirm precondition.
21. Several flagged accounts can exist (imported backup, or tests that create one next to the seed). The Dashboard card uses `accounts->firstWhere('is_emergency_fund', true)`: the first flagged row in the unordered query (SQLite rowid order => oldest). The Net Worth page shows the "Emergency Fund" pill and the delete/rename protections on EVERY flagged account. `ensureEmergencyFund` only guarantees at least one; a flagged account in the `debt` category is legal in an import and would be subtracted from net worth while the dashboard card shows its balance as the emergency fund.
22. Emergency-fund target range: the Dashboard code and its input enforce 3-24 (`min:3`, `min="3"`), the design doc said 1-24, and the backup importer accepts 1-24. A backup with `emergency_fund_months` 1 or 2 therefore loads fine (the dashboard hydrates whatever is stored, `?? 6` only for null) but the UI cannot set those values. The out-of-range test uses 2, 0 and 25 (all revert silently to the saved value; nothing is written).
23. The emergency-fund target input is `wire:model.live`, so EVERY keystroke runs the validator: typing "12" passes through "1", which is below 3, and is immediately reverted to the saved value; the design doc's intent was commit on blur/Enter. A port should commit on blur/Enter and keep the same silent-revert-on-invalid semantics (3-24 integer; empty/non-integer => revert).
24. Copy that contradicts the design doc: the shipped goal label is `Goal: N months` (no "fixed costs"; "months fixed costs" only appears in the runway badge) and the runway is based on `categoryTotal(FixedCosts)` including the misc buffer, not on income.
25. The seeded Emergency Fund row has `sort_order` 0 and balance 0, and `mount`/hero totals include it in Savings (no special treatment): a fresh install shows Savings `$0` and the dashboard card `$0` with a `Goal: 6 months` editor and no runway badge.

Dashboard-specific
26. `uncategorizedExpenseCount` counts ALL-TIME uncategorized expenses (not limited to this month), while the Spending Plan card's actuals are this calendar month's categorized expenses only. Expenses dated later in the current month are included; the old date comparison was inclusive of the whole last day. `ignored` expenses are summed but never displayed.
27. The Spending Plan card computes `$withinIdeal`/`$gfHealthy` but never uses them; colors are only red (over its planned amount or negative percent) or neutral. Do not port ideal-range coloring on this card.
28. Over/left logic uses `$total > 0` as the gate: a $0 or negative category total (e.g. negative Guilt-Free) shows just the total, with no spent figure, and its bar width is `min(max(planPercent, 0), 100)`, not spent progress. `$over` requires `actualSpent > total` (equality is "left" with `$0 left`). The percent pill is red when over or when the PLAN percent is negative.
29. The Debt Free card has two modes and different link targets; "eligible" debts are only those with BOTH APR and minimum payment non-null and balance > 0, and `total_debt` only sums those. The sidebar "Debt Payoff" entry appears for ANY debt-category row (even with no APR/min/balance), so the nav entry and the dashboard card can disagree.
30. `debtPayoff()` passes rows WITHOUT `name`, so the calculator names every debt `'Debt'`: `$monthBalances['Debt']` is overwritten by each debt in sorted order (the timeline shows only the LAST debt's balance) and `payoff_order` records only the first debt that reaches zero. The dashboard only consumes `payoff_date`, `total_debt`, so the output is correct; a port must not "fix" this in a way that changes `months_to_payoff` (it is computed from real per-debt balances). The Debt Payoff page (not in this scope) passes real names.
31. `DebtPayoffCalculator` is a float simulation. Preserve the exact operation order: interest accrual on every debt first (`balance += balance * (rate/100/12)` where the monthly rate is `((float) rate) / 100 / 12`), then the lump sum (only in month `$lumpSumMonth`, filling debts in sorted order with `min(remaining, balance)`), then `activeMinimums` is the sum of `minimum_payment` of debts with `balance > 0` AFTER interest and lump sum, then `surplus = max(0, totalPayment - activeMinimums)`, then each debt pays `min(minimum, balance)`, then the surplus goes to debts in sorted order (target first, overflow to the next in the same month). Termination check is `sum(balance) <= 0` at the START of each iteration, so a month is only counted when something remains. Paying exactly the balance gives exactly 0.0 (no epsilon), residues like 1e-9 would cost an extra month (same in JS doubles).
32. Calculator total-payment semantics: if the sum of active minimums exceeds `totalMonthlyPaymentCents`, surplus is 0 but ALL minimums are still paid (the total payment is not a hard cap on total payments). A zero-minimum debt is paid only from surplus. A debt whose payments never cover its interest hits `MAX_MONTHS = 360` and returns months 360 (the Dashboard then displays a date 30 years out, never a "never" message). Rounding happens only when recording output: `timeline.balances` are `max(0, (int) round(balance))`, `timeline.interest` and `total_interest_paid` are `(int) round(cumulative float interest)`.
33. Sorting in the calculator: avalanche = interest rate desc then balance asc; snowball = balance asc then interest rate desc; any strategy string other than `'snowball'` behaves as avalanche (the `default` arm). PHP 8 `sort` with a callback is stable, so full ties (same rate and balance) keep input order. For avalanche the ordering is computed once from the starting balances and never re-sorted.
34. `payoff_date` = `Carbon::now()->addMonthsNoOverflow(months)` (day-of-month clamps to the last day instead of rolling over: Jan 31 + 1 month = Feb 28/29); only `M Y` is shown on the dashboard.
35. Windfall: the component still carries windfall state and `saveWindfallPlan`/`cancelWindfall` (and 7 tests) though the panel lives on the Spending Plans page; visiting the dashboard still creates the default windfall row (30/50/10/10). `saveWindfallPlan` sets the error `Splits must add up to 100%.` on `windfallSavings` when the sum is not 100; per-field rules `required|integer|min:0|max:100`.
36. Vision `sort_order`: the first category or vision in a list gets `1` (not 0) because `max()` of nothing is null and `null + 1 = 1`; later additions get `max + 1`; reordering rewrites 0-based indexes. A category list that mixes 1-based (added) and 0-based (reordered) values is fine because only relative order matters, but ties are broken by `id`. Vision numbering is per category (`WHERE category_id = X`, or `IS NULL`).
37. Dragging only reorders WITHIN one list (each category's list and the Uncategorized list are independent sortables); there is no move-between-categories feature, and the reorder methods do no ownership checks (any id in the array gets the position index, even an id from another list). Posted ids arrive as strings from `dataset`.
38. The add-vision input open-state sentinel for the Uncategorized list is the integer `0` (not null); `null` means "no add input open". `newVisionText` is shared across all add inputs, so opening a second add row keeps the half-typed text. `addVision` closes the add input and clears the text on success; on validation failure it stays open.
39. The Escape-key handlers on the add-vision inputs are written `wire:keydown.escape="\$set('addVisionToCategoryId', null)"` (a literal backslash before `$set` in the Blade source); whether this actually works in the browser is unverified and the tests do not cover it. Do not treat Escape-to-cancel as required parity; the sibling input patterns (Enter to submit) are.
40. Locked read mode renders every category heading even when it has no visions; an Uncategorized sub-heading only appears when categories also exist; with no categories and no visions the only text is `Unlock to add categories and visions.`, and the lock icon button is always visible (`aria-label` is `Unlock list` / `Lock list`).
41. Category delete modal copy says visions "will become uncategorized" and relies on the FK `ON DELETE SET NULL` (`nullOnDelete`); the vision delete modal says "item" while the button aria-labels say "vision". Delete requires no confirm precondition at the method level (tests call `removeVision` / `removeCategory` directly).
42. Recent Expenses: shows 6 rows ordered by `date` desc then `id` desc, includes ALL accounts, uncategorized and `ignored` expenses; amount is the ONLY two-decimal money on these pages (`format_cents($e->amount, 2)`), date `M j`; the avatar letter is the uppercased first CHARACTER of the merchant (multibyte-aware). A merchant of '' would yield an empty initial (the DB column is NOT NULL but may be empty from an import... import requires `required|string`, which rejects empty strings).
43. Eloquent returns `Expense.date` as a date at start-of-day; format `M j` has no year, so an expense from last year shows only month/day.
44. Test-suite artifacts to NOT port as behavior: Dashboard test 12 (`$15,000` is satisfied by the Savings legend, not the card), test 52 (asserts the absence of a string the page never renders), and the stale test name in test 16. Tests 31/32 assert exact `wire:click` attribute strings; in the new app assert behavior instead (locked mode hides add/edit controls; unlocked shows them).
45. Page title/eyebrow copy: Net Worth page eyebrow `Net Worth`, title `What you own & owe`, no subtitle. Dashboard has no page title; its first visible text is the eyebrow `Your Net Worth`.
46. Backup import details that affect these pages: importer requires `profile` to be a non-empty object but does not require its keys; profile `emergency_fund_months` 1-24; `net_worth_accounts` rows are inserted verbatim (including negative balances, multiple flagged rows, `interest_rate` 0-100, `minimum_payment >= 0`); `rich_life_visions[].category_name` joins by NAME (duplicates resolve to the last category with that name); `rich_life_vision_categories` may be absent; after import, a flagged emergency fund is guaranteed to exist (created if missing: savings, 'Emergency Fund', 0, sort_order 0). A backup from the era before `emergency_fund_months` imports with the default 6.

