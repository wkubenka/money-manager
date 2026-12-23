# Old Laravel app: Expenses behavioral reference (commit 1085625)

Source files read (all via `git show 1085625:<path>`): resources/views/pages/expenses/⚡index.blade.php (1216 lines, whole), app/Services/CsvExpenseImporter.php, app/Models/{Expense,ExpenseAccount}.php, app/Enums/SpendingCategory.php, database/migrations/{2026_02_14_040559_create_expense_accounts_table, 2026_02_14_040600_create_expenses_table, 2026_02_14_052024_drop_notes_from_expenses_table, 2026_02_14_054912_make_expense_category_nullable, 2026_02_15_001046_add_import_tracking_to_expenses_table}.php, the `expenses`/`expense_accounts` part of 2026_03_08_162930_remove_auth_and_user_scoping.php, database/factories/{Expense,ExpenseAccount}Factory.php, routes/expenses.php, resources/views/layouts/app/sidebar.blade.php, resources/views/components/{page-heading,action-message}.blade.php (the page uses only `page-heading`), app/helpers.php (format_cents, sanitize_money_input), the expense part of app/Services/DataImporter.php, tests/Feature/Expenses/{ImportExpensesTest,ManageExpenseAccountsTest,ManageExpensesTest}.php, and docs/superpowers/specs/2026-12-14-expenses-csv-import-design.md (the "design doc").

Not repeated here (see `2026-12-09-spending-plans-parity-reference.md`): the `SpendingCategory` enum, labels, colors and `spendingCases()` (its §2), `format_cents` / `sanitize_money_input` (its §4). Reminders of what this page relies on:

- `SpendingCategory` values: `fixed_costs`, `investments`, `savings`, `guilt_free`, `ignored`. Labels: Fixed Costs, Investments, Savings, Guilt-Free, Ignored. `cases()` = all 5 in that order (every picker, menu and button row on this page uses it). `spendingCases()` = the first 4 (totals chips, monthly history, the factory). `vaultColor()` hexes: fixed `#6da6d8`, investments `#4ebb78`, savings `#c8a96e`, guilt-free `#c084fc`, ignored `#9aad9e` (the page also uses `#9aad9e` as the fallback color for "no category").
- `format_cents(int $cents, int $decimals = 0)` = `number_format($cents / 100, $decimals)`: "," thousands, "." decimal, half away from zero. `sanitize_money_input` = `str_replace([',', '$', ' '], '', $v)`.
- `<x-page-heading>` (props `title`, `subtitle`, `eyebrow`): markup in `2026-12-11-net-worth-dashboard-parity-reference.md` §0. Text goes through `__()` and is HTML-escaped, so `Track & categorize` renders as `Track &amp; categorize`.
- Every `__('...')` here is a passthrough of the English text (no translation files); `:name` placeholders are replaced.

Test counts: ImportExpensesTest 42, ManageExpensesTest 30, ManageExpenseAccountsTest 12 (84 total; "deleting an expense account cascades to its expenses" appears in both of the last two files).

---------------------------------------------------------------------------
## 0. ROUTES, NAV ENTRY, PAGE FRAME AND HEADING
---------------------------------------------------------------------------

`routes/expenses.php` (verbatim):

```php
<?php

use Illuminate\Support\Facades\Route;

Route::livewire('expenses', 'pages::expenses.index')
    ->name('expenses.index');
```

- One route: `GET /expenses`, name `expenses.index`, Livewire component `pages::expenses.index` (file `resources/views/pages/expenses/⚡index.blade.php`). `routes/web.php` does `require __DIR__.'/expenses.php';`. No route parameters or query string: the selected tab lives only in component state (`selectedAccountId`), so a reload returns to "All".
- Sidebar entry, verbatim (group "Track", after Net Worth):

```php
['id' => 'expenses', 'label' => 'Expenses', 'icon' => 'credit-card', 'href' => route('expenses.index'), 'current' => request()->routeIs('expenses.*')],
```

  - Label "Expenses", icon `credit-card`, active on any `expenses.*` route. There is NO badge, count or warning on the nav entry (the sidebar has no reference to expense counts). The uncategorized count appears only inside the page.
- Test `expenses page is accessible`: `$this->get(route('expenses.index'))->assertOk()` with an empty database.
- Page frame, verbatim (template lines 562-571):

```blade
<section class="w-full px-10 py-9 max-w-[1320px] mx-auto">
    @php
        $monthLabel = now()->format('F Y');
        $activeCategory = str_starts_with($selectedAccountId, 'category:')
            ? \App\Enums\SpendingCategory::tryFrom(substr($selectedAccountId, 9))
            : null;
    @endphp

    <div class="flex items-start justify-between mb-6">
        <x-page-heading eyebrow="Expenses" title="Track & categorize" />
```

- Single root `<section>`, `max-w-[1320px]` centered, `px-10 py-9`. Heading: eyebrow "Expenses", title "Track & categorize", no subtitle.
- `$monthLabel` = current month as `F Y` (e.g. "December 2026"), from the server clock. `$activeCategory` = the `SpendingCategory` for a `category:<value>` tab; null for any other tab and for an unknown value.
- The header row's right-hand side (account actions) is in §3.1. With no accounts, the page shows only the heading, the "Get started" card, and (outside the `@if`) the three confirmation modals.

---------------------------------------------------------------------------
## 1. DATA MODEL
---------------------------------------------------------------------------

Net result of the migrations (`user_id` and its indexes were dropped by 2026_03_08_162930):

| table | column | type | null | default | origin |
|---|---|---|---|---|---|
| expense_accounts | id | bigint PK | no | | create |
| expense_accounts | name | string (varchar 255) | no | | create |
| expense_accounts | created_at, updated_at | timestamps | yes | | create |
| expenses | id | bigint PK | no | | create |
| expenses | expense_account_id | FK expense_accounts.id, cascadeOnDelete | no | | create |
| expenses | merchant | string (255) | no | | create |
| expenses | amount | unsignedInteger (cents) | no | | create |
| expenses | category | string (enum value) | YES | NULL | created NOT NULL; 2026_02_14_054912 made it nullable |
| expenses | date | date | no | | create |
| expenses | is_imported | boolean | no | false | 2026_02_15_001046 (after `date`) |
| expenses | reference_number | string (255) | yes | NULL | 2026_02_15_001046 |
| expenses | created_at, updated_at | timestamps | yes | | create |

- Dropped: `expenses.notes` (2026_02_14_052024), `user_id` on both tables (2026_03_08_162930).
- Indexes that remain: `(expense_account_id, reference_number)` (2026_02_15). The old `(user_id, date)` index went with `user_id`. No unique constraints anywhere: duplicate account names and duplicate reference numbers are allowed.
- Deleting an account cascades to its expenses through the FK; tests assert it (needs SQLite foreign keys on).
- Account order: `orderBy('name')` in SQLite is BINARY, so uppercase names sort before lowercase ones.

`app/Models/Expense.php` (verbatim, body):

```php
    protected $fillable = [
        'expense_account_id',
        'merchant',
        'amount',
        'category',
        'date',
        'is_imported',
        'reference_number',
    ];

    protected function casts(): array
    {
        return [
            'category' => SpendingCategory::class,
            'amount' => 'integer',
            'date' => 'date',
            'is_imported' => 'boolean',
        ];
    }

    public function expenseAccount(): BelongsTo
    {
        return $this->belongsTo(ExpenseAccount::class);
    }
```

`app/Models/ExpenseAccount.php` (verbatim, body): `protected $fillable = ['name'];` and `public function expenses(): HasMany { return $this->hasMany(Expense::class); }`.

- `date` is a `date` cast: reads give a Carbon; the page formats it `M j, Y` (list) or `Y-m-d` (edit form, importer). Laravel's date cast may WRITE a `Y-m-d 00:00:00` string rather than `Y-m-d` when saving a string/Carbon (I could not run it to confirm). The old monthly filters compare against Carbon bounds (`startOfMonth()`, `endOfMonth()`), which bind as `Y-m-d H:i:s` strings, so if a port stores plain `Y-m-d`, an expense dated exactly the 1st of a month would compare as `'2026-12-01' < '2026-12-01 00:00:00'` and fall into history instead of this month. A port should compare on calendar dates (`date >= first AND date <= last`).
- The backup file (DataImporter validation, per expense): `merchant` required string max 255, `amount` required integer min 0, `category` nullable and one of the five enum values, `date` required `Y-m-d`, `is_imported` sometimes boolean, `reference_number` sometimes nullable string max 255; per account `name` required string max 255. Rows are created with `$account->expenses()->create($expenseData)`.

`ExpenseAccountFactory` (verbatim `definition`): `'name' => fake()->randomElement(['Chase Checking', 'Amex Credit Card', 'Wells Fargo Savings', 'Capital One Card', 'Venmo', 'Cash', 'Apple Card'])`.

`ExpenseFactory` (verbatim, matters for reading the tests):

```php
    public function definition(): array
    {
        return [
            'expense_account_id' => ExpenseAccount::factory(),
            'merchant' => fake()->randomElement([
                "Trader Joe's", 'Amazon', 'Shell Gas', 'Netflix',
                'Starbucks', 'Target', 'Whole Foods', 'Costco',
                'Spotify', 'Uber', 'Chipotle', 'Walgreens',
            ]),
            'amount' => fake()->numberBetween(100, 50000),
            'category' => fake()->randomElement(SpendingCategory::spendingCases()),
            'date' => fake()->dateTimeBetween('-30 days', 'now'),
            'is_imported' => false,
        ];
    }

    public function imported(): static   // is_imported true, reference_number fake()->unique()->sha1()
    public function category(SpendingCategory $category): static   // category = $category
```

- Factory defaults: a random one of the 4 spending categories (never null, never ignored), a random date in the last 30 days (so it can fall in the previous month), `is_imported = false`, no reference number, a new account per expense unless `expense_account_id` is given. Tests that need a specific category, null category, or date pass them explicitly.

---------------------------------------------------------------------------
## 2. COMPONENT: STATE, COMPUTED PROPERTIES AND ACTIONS
---------------------------------------------------------------------------

### 2.1 Imports and public state (verbatim, template lines 3-62)

```php
use App\Enums\SpendingCategory;
use App\Models\Expense;
use App\Models\ExpenseAccount;
use App\Services\CsvExpenseImporter;
use Illuminate\Validation\Rule;
use Livewire\Attributes\Computed;
use Livewire\Component;
use Livewire\WithFileUploads;

new class extends Component {
    use WithFileUploads;

    // Tab selection
    public string $selectedAccountId = 'all';

    // Infinite scroll
    public int $perPage = 25;

    // Add expense form
    public string $newMerchant = '';
    public string $newAmount = '';
    public string $newCategory = '';
    public string $newDate = '';
    public string $newAccountId = '';
    // First account setup
    public string $firstAccountName = '';

    // Account rename
    public string $renamingAccountName = '';
    public bool $isRenamingAccount = false;

    // Inline editing
    public ?int $editingExpenseId = null;
    public string $editingMerchant = '';
    public string $editingAmount = '';
    public string $editingCategory = '';
    public string $editingDate = '';
    public string $editingAccountId = '';
    // CSV import
    public mixed $csvFile = null;
    public array $parsedRows = [];
    public array $selectedRows = [];
    public bool $showImportModal = false;
    public ?int $importAccountId = null;
    public string $importFeedback = '';
    public array $matchedExpenses = [];
    public array $selectedMatches = [];

    // Monthly history
    public bool $showMonthlyHistory = false;

    // Bulk categorize prompt
    public bool $showBulkCategorizeModal = false;
    public string $bulkCategorizeMerchant = '';
    public string $bulkCategorizeCategory = '';
    public int $bulkCategorizeCount = 0;

    // Delete confirmations
    public ?int $confirmingDeleteExpenseId = null;
    public bool $confirmingDeleteAccount = false;
```

Defaults and meaning:

| property | default | meaning |
|---|---|---|
| `selectedAccountId` | `'all'` | The tab. Overloaded string: `'all'`, `'uncategorized'`, `'category:<enum value>'`, or an account id as a numeric string. Everything keys off it (filter, add form, header actions). |
| `perPage` | 25 | Page size of the list (infinite scroll). |
| `newMerchant`, `newAmount`, `newCategory`, `newDate`, `newAccountId` | `''` | Add-expense form. `newDate` is filled client-side (see §3.7). |
| `firstAccountName` | `''` | The "Get started" input. |
| `renamingAccountName`, `isRenamingAccount` | `''`, false | Rename-account mode for the selected tab. |
| `editingExpenseId` (`?int`), `editingMerchant`, `editingAmount`, `editingCategory`, `editingDate`, `editingAccountId` | null, `''` | Inline edit of one expense. |
| `csvFile` | null | Livewire temporary upload (`WithFileUploads`). |
| `parsedRows`, `selectedRows`, `matchedExpenses`, `selectedMatches` | `[]` | Import review state. `selectedRows`/`selectedMatches` hold array indexes (checkbox values arrive as strings). |
| `showImportModal` | false | |
| `importAccountId` (`?int`) | null | Target account of the import. |
| `importFeedback` | `''` | Warning text in the import modal. |
| `showMonthlyHistory` | false | "Previous months" expanded. |
| `showBulkCategorizeModal`, `bulkCategorizeMerchant`, `bulkCategorizeCategory`, `bulkCategorizeCount` | false, `''`, `''`, 0 | Bulk-categorize prompt. |
| `confirmingDeleteExpenseId` (`?int`), `confirmingDeleteAccount` | null, false | Delete confirmations (modals bound to these). |

- Livewire lifecycle caveat for the port: `updated*` hooks (`updatedSelectedAccountId`, `updatedNewMerchant`, `updatedCsvFile`) fire only when the CLIENT changes the property (wire:model / `$set`), never when server code assigns it. Several actions below set `selectedAccountId` server-side and therefore do NOT reset paging, edit or rename state (see §6).
- There are no `Computed` caches across requests: each request recomputes; `resetExpensesCaches()` just drops the in-request memo.

### 2.2 Computed properties and queries (verbatim, template lines 64-177)

```php
    #[Computed]
    public function accounts()
    {
        return ExpenseAccount::query()->orderBy('name')->get();
    }

    #[Computed]
    public function uncategorizedCount(): int
    {
        return Expense::query()->whereNull('category')->count();
    }

    #[Computed]
    public function expenses()
    {
        $query = Expense::query()->with('expenseAccount')
            ->latest('date')
            ->latest('id');

        $this->applyTabFilter($query);

        return $query->take($this->perPage)->get();
    }

    #[Computed]
    public function hasMore(): bool
    {
        $query = Expense::query();

        $this->applyTabFilter($query);

        return $query->count() > $this->perPage;
    }

    #[Computed]
    public function monthlyTotal(): int
    {
        $query = Expense::query()
            ->where('category', '!=', SpendingCategory::Ignored)
            ->whereBetween('date', [now()->startOfMonth(), now()->endOfMonth()]);

        $this->applyTabFilter($query);

        return (int) $query->sum('amount');
    }

    #[Computed]
    public function categoryTotals(): array
    {
        $query = Expense::query()
            ->whereBetween('date', [now()->startOfMonth(), now()->endOfMonth()]);

        $this->applyTabFilter($query);

        $totals = [];
        foreach (SpendingCategory::spendingCases() as $category) {
            $totals[$category->value] = (int) (clone $query)->where('category', $category->value)->sum('amount');
        }

        return $totals;
    }

    #[Computed]
    public function monthlyHistory(): array
    {
        $query = Expense::query()
            ->where('date', '<', now()->startOfMonth())
            ->where('category', '!=', SpendingCategory::Ignored);

        $this->applyTabFilter($query);

        $expenses = (clone $query)
            ->selectRaw("strftime('%Y-%m', date) as month, sum(amount) as total")
            ->groupByRaw("strftime('%Y-%m', date)")
            ->orderByDesc('month')
            ->get();

        $months = [];
        foreach ($expenses as $row) {
            $categoryTotals = [];
            foreach (SpendingCategory::spendingCases() as $category) {
                $catQuery = Expense::query()
                    ->where('category', $category->value)
                    ->whereRaw("strftime('%Y-%m', date) = ?", [$row->month]);

                $this->applyTabFilter($catQuery);

                $catTotal = (int) $catQuery->sum('amount');
                if ($catTotal > 0) {
                    $categoryTotals[$category->value] = $catTotal;
                }
            }

            $months[] = [
                'month' => $row->month,
                'label' => \Carbon\Carbon::createFromFormat('Y-m', $row->month)->format('F Y'),
                'total' => (int) $row->total,
                'categories' => $categoryTotals,
            ];
        }

        return $months;
    }

    private function applyTabFilter($query): void
    {
        if ($this->selectedAccountId === 'uncategorized') {
            $query->whereNull('category');
        } elseif (str_starts_with($this->selectedAccountId, 'category:')) {
            $query->where('category', substr($this->selectedAccountId, 9));
        } elseif ($this->selectedAccountId !== 'all') {
            $query->where('expense_account_id', $this->selectedAccountId);
        }
    }
```

SQL meaning, per property (all unscoped by account unless the tab filter applies):

- `accounts`: `SELECT * FROM expense_accounts ORDER BY name` (binary collation, so "Zed" sorts before "alpha"). Drives the tabs, the add-form account picker, the edit picker and the "no accounts" branch.
- `uncategorizedCount`: `SELECT COUNT(*) FROM expenses WHERE category IS NULL`. NOT tab-filtered and NOT account-filtered. `ignored` rows are not counted (they have a non-null category).
- `expenses`: `SELECT * FROM expenses [WHERE <tab filter>] ORDER BY date DESC, id DESC LIMIT :perPage`, with the account relation eager-loaded. Ties on date break by id descending (newest entered first).
- `hasMore`: `SELECT COUNT(*) ... [WHERE <tab filter>] > perPage`.
- `monthlyTotal`: `SELECT SUM(amount) FROM expenses WHERE category != 'ignored' AND date BETWEEN :startOfMonth AND :endOfMonth [AND <tab filter>]`, cast to int (0 when none). In SQL `category != 'ignored'` is NULL (not true) for rows with `category IS NULL`, so uncategorized expenses are excluded from the total. Bounds are `now()->startOfMonth()` / `now()->endOfMonth()` (server local time).
- `categoryTotals`: for each of the 4 spending cases, `SUM(amount) WHERE date BETWEEN month bounds AND category = :value [AND tab filter]`, int (0 if none). No ignored filter needed (ignored is not one of the four). Keys are enum values.
- `monthlyHistory`: groups `WHERE date < :startOfMonth AND category != 'ignored' [AND tab filter]` by `strftime('%Y-%m', date)`, ordered by month DESC, with `SUM(amount)` as that month's `total`. NULL-category rows are dropped here too (same `!=` rule). Each month then gets, per spending case, a separate sum query (same tab filter), kept only when `> 0`, keyed by enum value, in `spendingCases()` order. `label` = the month as `F Y` (e.g. "November 2026"). Result shape: `[['month' => '2026-11', 'label' => 'November 2026', 'total' => int cents, 'categories' => ['fixed_costs' => int, ...]], ...]`. A month's `total` equals the sum of its category chips (since the only non-null non-ignored values are the four).
  - It is bounded only above: it lists every past month back to the first expense, with no limit. Future-dated expenses (after the end of the current month) appear in the list but in neither the total nor the history.
- `applyTabFilter` (the tab filtering): `uncategorized` -> `WHERE category IS NULL`; `category:<v>` -> `WHERE category = '<v>'` (any string after the prefix, unvalidated; an unknown value yields an empty list); `all` -> no filter; anything else -> `WHERE expense_account_id = <selectedAccountId>` (a string compared to the integer column; a stale or non-numeric id yields an empty list, or no match). Category and uncategorized tabs span ALL accounts.
- Effect of tabs on the totals card: it always shows, for the CURRENT tab's filter. On `uncategorized` the monthly total is always 0 (`category IS NULL AND category != 'ignored'` is never true) and there are no chips. On a `category:x` tab the total is that category's total only.

### 2.3 Actions (verbatim)

Tab, paging and the add form (template lines 179-244):

```php
    public function updatedSelectedAccountId(): void
    {
        $this->perPage = 25;
        $this->cancelEdit();
        $this->cancelRename();
        $this->resetExpensesCaches();
    }

    public function loadMore(): void
    {
        $this->perPage += 25;
        unset($this->expenses, $this->hasMore);
    }

    public function updatedNewMerchant(): void
    {
        if (empty($this->newMerchant) || ! empty($this->newCategory)) {
            return;
        }

        $recentExpense = Expense::query()
            ->where('merchant', $this->newMerchant)
            ->latest('date')
            ->first();

        if ($recentExpense) {
            $this->newCategory = $recentExpense->category->value;
        }
    }

    public function addExpense(): void
    {
        // Auto-set account from selected tab
        if (is_numeric($this->selectedAccountId)) {
            $this->newAccountId = $this->selectedAccountId;
        }

        $this->newAmount = sanitize_money_input($this->newAmount);

        $this->validate([
            'newAccountId' => ['required', 'integer'],
            'newMerchant' => ['required', 'string', 'max:255'],
            'newAmount' => ['required', 'numeric', 'min:0.01'],
            'newCategory' => ['required', Rule::enum(SpendingCategory::class)],
            'newDate' => ['required', 'date'],
        ], [], [
            'newAccountId' => 'account',
            'newMerchant' => 'merchant',
            'newAmount' => 'amount',
            'newCategory' => 'category',
            'newDate' => 'date',
        ]);

        Expense::create([
            'expense_account_id' => $this->newAccountId,
            'merchant' => $this->newMerchant,
            'amount' => (int) round($this->newAmount * 100),
            'category' => $this->newCategory,
            'date' => $this->newDate,
        ]);

        $this->newMerchant = '';
        $this->newAmount = '';
        $this->newCategory = '';
        $this->resetExpensesCaches();
    }
```

- `updatedSelectedAccountId` runs only on client-side changes (tab clicks, chips, the "Review" link): resets `perPage` to 25, cancels any inline edit, cancels rename, drops caches.
- `loadMore`: `perPage += 25` (no upper bound, no guard on `hasMore`); drops only `expenses` and `hasMore`.
- `updatedNewMerchant` (fires on BLUR of the merchant input because of `wire:model.blur`): returns early if the merchant is empty (PHP `empty`: `''` and `'0'`) or a category is already chosen (`! empty($this->newCategory)`). Otherwise finds the latest expense with EXACTLY that merchant (`merchant = :m ORDER BY date DESC LIMIT 1`; case-sensitive in SQLite; ANY account; ties on date are unspecified; includes rows with a NULL category) and copies `category->value`. If that expense has a null category, `$recentExpense->category` is null and `->value` raises an error (PHP warning converted to an exception by Laravel; and assigning null to the `string` property would be a TypeError anyway): the request fails with a server error. See §6.
- `addExpense`:
  - If the tab is an account tab (`is_numeric($selectedAccountId)`), `newAccountId` is overwritten with the tab's id. On All, category and uncategorized tabs the account picker value is used.
  - `newAmount` is sanitized (`,`, `$`, spaces removed) and written back into the field before validating.
  - Rules: `newAccountId` required|integer (NOT `exists`); `newMerchant` required|string|max:255; `newAmount` required|numeric|min:0.01; `newCategory` required and `Rule::enum(SpendingCategory::class)` (so `ignored` is allowed, and an invalid value fails); `newDate` required|date (anything `strtotime` reads). Custom attribute names: `account`, `merchant`, `amount`, `category`, `date` (so the Laravel messages read e.g. "The merchant field is required.").
  - Writes `Expense::create([... 'amount' => (int) round($this->newAmount * 100) ...])` (PHP `round`, half away from zero, on a float product: use the `phpRound` helper). `is_imported` is not passed, so it is false and `reference_number` is null.
  - Resets: merchant, amount and category to `''`; KEEPS `newDate` and `newAccountId`. Drops caches. No modal. The tests assert exactly this.

Inline edit (template lines 246-292):

```php
    public function editExpense(int $expenseId): void
    {
        $expense = Expense::findOrFail($expenseId);

        $this->editingExpenseId = $expenseId;
        $this->editingMerchant = $expense->merchant;
        $this->editingAmount = number_format($expense->amount / 100, 2, '.', '');
        $this->editingCategory = $expense->category?->value ?? '';
        $this->editingDate = $expense->date->format('Y-m-d');
        $this->editingAccountId = (string) $expense->expense_account_id;
    }

    public function updateExpense(): void
    {
        $this->editingAmount = sanitize_money_input($this->editingAmount);

        $validated = $this->validate([
            'editingMerchant' => ['required', 'string', 'max:255'],
            'editingAmount' => ['required', 'numeric', 'min:0.01'],
            'editingCategory' => ['required', Rule::enum(SpendingCategory::class)],
            'editingDate' => ['required', 'date'],
            'editingAccountId' => ['required', 'integer'],
        ]);

        $expense = Expense::findOrFail($this->editingExpenseId);

        $expense->update([
            'merchant' => $validated['editingMerchant'],
            'amount' => (int) round($validated['editingAmount'] * 100),
            'category' => $validated['editingCategory'],
            'date' => $validated['editingDate'],
            'expense_account_id' => $validated['editingAccountId'],
        ]);

        $this->cancelEdit();
        $this->resetExpensesCaches();
    }

    public function cancelEdit(): void
    {
        $this->editingExpenseId = null;
        $this->editingMerchant = '';
        $this->editingAmount = '';
        $this->editingCategory = '';
        $this->editingDate = '';
        $this->editingAccountId = '';
    }
```

- `editExpense`: `findOrFail`; fills the edit fields. Amount is shown as `number_format(amount/100, 2, '.', '')` (two decimals, no thousands separator); date as `Y-m-d`; category as the enum value, or `''` for a null category; account id as a string. Does NOT close any other open edit (only one `editingExpenseId` exists, so opening another replaces it).
- `updateExpense`: sanitizes the amount; rules `editingMerchant` required|string|max:255, `editingAmount` required|numeric|min:0.01, `editingCategory` required + enum (so a null-category expense cannot be saved without choosing one), `editingDate` required|date, `editingAccountId` required|integer (not `exists`). No custom attribute names (messages read "The editing merchant field is required."). Updates merchant, amount `(int) round(x * 100)`, category, date and account (an expense can move accounts here). Leaves `is_imported` and `reference_number` untouched. Then `cancelEdit()` and drops caches. `findOrFail($this->editingExpenseId)` with a null id would throw, but the Save button only exists while editing.
- `cancelEdit`: resets all six edit fields.

Categorize, change category, bulk categorize and remove (template lines 294-370):

```php
    public function categorizeExpense(int $expenseId, string $category): void
    {
        $expense = Expense::findOrFail($expenseId);

        if (! SpendingCategory::tryFrom($category)) {
            return;
        }

        $expense->update(['category' => $category]);

        $uncategorizedCount = Expense::query()
            ->where('merchant', $expense->merchant)
            ->whereNull('category')
            ->count();

        if ($uncategorizedCount > 0) {
            $this->bulkCategorizeMerchant = $expense->merchant;
            $this->bulkCategorizeCategory = $category;
            $this->bulkCategorizeCount = $uncategorizedCount;
            $this->showBulkCategorizeModal = true;
        }

        $this->resetExpensesCaches();
    }

    public function changeCategory(int $expenseId, string $category): void
    {
        if (! SpendingCategory::tryFrom($category)) {
            return;
        }

        Expense::findOrFail($expenseId)->update(['category' => $category]);

        $this->resetExpensesCaches();
    }

    public function bulkCategorize(): void
    {
        if (! SpendingCategory::tryFrom($this->bulkCategorizeCategory)) {
            return;
        }

        Expense::query()
            ->where('merchant', $this->bulkCategorizeMerchant)
            ->whereNull('category')
            ->update(['category' => $this->bulkCategorizeCategory]);

        $this->cancelBulkCategorize();
        $this->resetExpensesCaches();
    }

    public function cancelBulkCategorize(): void
    {
        $this->showBulkCategorizeModal = false;
        $this->bulkCategorizeMerchant = '';
        $this->bulkCategorizeCategory = '';
        $this->bulkCategorizeCount = 0;
    }

    public function confirmRemoveExpense(int $expenseId): void
    {
        $this->confirmingDeleteExpenseId = $expenseId;
    }

    public function cancelRemoveExpense(): void
    {
        $this->confirmingDeleteExpenseId = null;
    }

    public function removeExpense(int $expenseId): void
    {
        $expense = Expense::findOrFail($expenseId);

        $expense->delete();
        $this->confirmingDeleteExpenseId = null;
        $this->resetExpensesCaches();
    }
```

- `categorizeExpense(id, category)` (the buttons on uncategorized rows): `findOrFail` FIRST (a missing id throws), then silently returns on an invalid category (no write, no message). Updates the one expense. Then counts OTHER uncategorized expenses with the SAME merchant (exact match, ALL accounts, `category IS NULL`, evaluated after the update so it excludes the one just set). If the count is > 0 it stores `bulkCategorizeMerchant`, `bulkCategorizeCategory`, `bulkCategorizeCount` and opens the bulk modal (`showBulkCategorizeModal = true`). Drops caches. `ignored` is a valid category for it.
- `changeCategory(id, category)` (the menu on categorized rows): silent return on an invalid category BEFORE `findOrFail`; otherwise updates the category. No bulk prompt, no confirmation.
- `bulkCategorize`: silent return if the stored category is invalid; otherwise `UPDATE expenses SET category = :cat WHERE merchant = :m AND category IS NULL` (all accounts; never overwrites an already categorized expense), then `cancelBulkCategorize()` and drops caches. Note it re-uses the stored merchant/category, not the clicked row.
- `cancelBulkCategorize`: closes the modal and resets merchant, category and count.
- `confirmRemoveExpense(id)` sets `confirmingDeleteExpenseId` (opens the remove modal); `cancelRemoveExpense` clears it. `removeExpense(id)`: `findOrFail`, delete (hard delete, no soft delete), clear the confirming id, drop caches. No cascading effect, no undo.

Accounts (template lines 372-471):

```php
    // Account management

    public function createFirstAccount(): void
    {
        $this->validate([
            'firstAccountName' => ['required', 'string', 'max:255'],
        ]);

        $account = ExpenseAccount::create([
            'name' => $this->firstAccountName,
        ]);

        $this->firstAccountName = '';
        $this->selectedAccountId = (string) $account->id;
        $this->newAccountId = (string) $account->id;
        unset($this->accounts);
    }

    public function addAccount(): void
    {
        $account = ExpenseAccount::create([
            'name' => 'New',
        ]);

        $this->selectedAccountId = (string) $account->id;
        $this->newAccountId = (string) $account->id;
        $this->isRenamingAccount = true;
        $this->renamingAccountName = $account->name;
        unset($this->accounts);
        $this->resetExpensesCaches();
        $this->selectRenameInput();
    }

    public function startRenamingAccount(): void
    {
        if ($this->selectedAccountId === 'all') {
            return;
        }

        $account = ExpenseAccount::findOrFail($this->selectedAccountId);

        $this->isRenamingAccount = true;
        $this->renamingAccountName = $account->name;
        $this->selectRenameInput();
    }

    private function selectRenameInput(): void
    {
        $this->js("setTimeout(() => { const input = document.querySelector('input[wire\\\\:model=renamingAccountName]'); if (input) input.select(); }, 50)");
    }

    public function renameAccount(): void
    {
        $this->validate([
            'renamingAccountName' => ['required', 'string', 'max:255'],
        ]);

        $account = ExpenseAccount::findOrFail($this->selectedAccountId);

        $account->update(['name' => $this->renamingAccountName]);

        $this->isRenamingAccount = false;
        $this->renamingAccountName = '';
        unset($this->accounts);
    }

    public function cancelRename(): void
    {
        $this->isRenamingAccount = false;
        $this->renamingAccountName = '';
    }

    public function confirmRemoveAccount(): void
    {
        if ($this->selectedAccountId === 'all') {
            return;
        }

        $this->confirmingDeleteAccount = true;
    }

    public function cancelRemoveAccount(): void
    {
        $this->confirmingDeleteAccount = false;
    }

    public function removeAccount(): void
    {
        if ($this->selectedAccountId === 'all') {
            return;
        }

        $account = ExpenseAccount::findOrFail($this->selectedAccountId);

        $account->delete();
        $this->selectedAccountId = 'all';
        $this->confirmingDeleteAccount = false;
        unset($this->accounts);
        $this->resetExpensesCaches();
    }
```

- `createFirstAccount` (the "Get started" card): validates `firstAccountName` required|string|max:255; creates the account; clears the field; selects the new account's tab and presets `newAccountId`. Not trimmed. `unset($this->accounts)` only.
- `addAccount` (the "+ New account" tab button): NO validation and no name prompt; immediately creates an account named literally `New` (duplicates allowed), selects it, presets `newAccountId`, turns on rename mode with `renamingAccountName = 'New'`, drops caches, and runs `selectRenameInput()` which executes JS (50ms later) to select the text of the rename input so typing replaces "New". It does not reset `perPage` or cancel an inline edit (server-side assignment, no hook).
- `startRenamingAccount` (menu item "Rename account"): returns if the tab is `all`; `findOrFail($selectedAccountId)` (throws for `uncategorized` or `category:...`, unreachable from the UI because the menu only exists on account tabs); enables rename mode with the current name and selects the input text.
- `renameAccount`: validates `renamingAccountName` required|string|max:255; `findOrFail(selected)`; updates the name; leaves rename mode; clears the field; refreshes `accounts`. Not trimmed. Duplicates allowed.
- `cancelRename`: leaves rename mode and clears the field.
- `confirmRemoveAccount` (menu item "Delete account"): returns if `all`; otherwise opens the account-delete modal. It does NOT guard `uncategorized` / `category:` tabs (unreachable from the UI).
- `removeAccount`: returns if `all`; `findOrFail(selected)`; deletes the account (its expenses cascade); selects `all` (server-side, so no paging/edit/rename reset); closes the modal; drops caches.

CSV import actions (template lines 473-558):

```php
    // CSV Import

    public function openImportModal(): void
    {
        $this->importAccountId = is_numeric($this->selectedAccountId)
            ? (int) $this->selectedAccountId
            : null;
        $this->csvFile = null;
        $this->parsedRows = [];
        $this->selectedRows = [];
        $this->matchedExpenses = [];
        $this->selectedMatches = [];
        $this->importFeedback = '';
        $this->showImportModal = true;
    }

    public function updatedCsvFile(): void
    {
        $this->validate([
            'csvFile' => ['required', 'file', 'mimes:csv,txt', 'max:2048'],
        ]);

        $this->parseCSV();
    }

    public function parseCSV(): void
    {
        $this->importFeedback = '';
        $this->matchedExpenses = [];

        if (! $this->csvFile || ! $this->importAccountId) {
            return;
        }

        $importer = app(CsvExpenseImporter::class);
        $result = $importer->parse($this->csvFile->getRealPath(), $this->importAccountId);

        $this->parsedRows = $result['parsedRows'];
        $this->matchedExpenses = $result['matchedExpenses'];
        $this->selectedRows = array_keys($this->parsedRows);
        $this->selectedMatches = array_keys($this->matchedExpenses);
        $this->importFeedback = $result['feedback'];
    }

    public function importExpenses(): void
    {
        if (! $this->importAccountId || (empty($this->selectedRows) && empty($this->selectedMatches))) {
            return;
        }

        $importer = app(CsvExpenseImporter::class);
        $importer->import(
            $this->selectedRows,
            $this->parsedRows,
            $this->selectedMatches,
            $this->matchedExpenses,
            $this->importAccountId,
        );

        $this->showImportModal = false;
        $this->csvFile = null;
        $this->parsedRows = [];
        $this->selectedRows = [];
        $this->matchedExpenses = [];
        $this->selectedMatches = [];
        $this->resetExpensesCaches();
    }

    public function cancelImport(): void
    {
        $this->showImportModal = false;
        $this->csvFile = null;
        $this->parsedRows = [];
        $this->selectedRows = [];
        $this->matchedExpenses = [];
        $this->selectedMatches = [];
        $this->importFeedback = '';
    }

    // Helpers


    private function resetExpensesCaches(): void
    {
        unset($this->expenses, $this->hasMore, $this->monthlyTotal, $this->categoryTotals, $this->monthlyHistory, $this->uncategorizedCount);
    }
```

- `openImportModal`: `importAccountId` = the tab's id as int when the tab is an account tab, else null. Clears the file and all review state, clears feedback, shows the modal. (Only reachable on account tabs: §3.1.)
- `updatedCsvFile` (fires when the upload finishes): validates `csvFile` required|file|mimes:csv,txt|max:2048 (2 MB; error shown in the modal), then `parseCSV()`. When validation fails nothing else is cleared (stale feedback stays).
- `parseCSV`: clears feedback and matches; returns silently if there is no file or no `importAccountId` (no message); calls `CsvExpenseImporter::parse($file->getRealPath(), $importAccountId)` and stores `parsedRows`, `matchedExpenses`, `importFeedback`; selects ALL rows and ALL matches by default (`array_keys`).
- `importExpenses`: returns silently if there is no account or nothing is selected (the button is also disabled then). Calls `CsvExpenseImporter::import(...)`, closes the modal, clears file and review state (NOT `importFeedback`, which is cleared on next open), drops caches. Does not change tab, no success message, no toast, no `perPage` change.
- `cancelImport`: closes the modal and clears file, review state and feedback.
- Closing the modal with the modal's own X / Escape / backdrop (flux `wire:model` binding) only sets `showImportModal` false; it runs none of the cancel methods, so review state lingers until the next `openImportModal` resets it. The same goes for the three other modals.
- `resetExpensesCaches()` drops `expenses, hasMore, monthlyTotal, categoryTotals, monthlyHistory, uncategorizedCount` (not `accounts`).

---------------------------------------------------------------------------
## 3. MARKUP, IN PAGE ORDER
---------------------------------------------------------------------------

Everything is Livewire + Flux Free components (`flux:input`, `flux:select`, `flux:button`, `flux:dropdown`, `flux:menu`, `flux:modal`, `flux:icon.*`) with inline styles; colors are the Vault theme variables (`vault-text`, `vault-textsub`, `vault-muted`, `vault-card`, `vault-card-bd`, `vault-accent`, `vault-warm`, `vault-red`). Number formats are noted per block. `Y-m-d` and `M j, Y` are PHP date formats ("Feb 1, 2026").

Flux note: `flux:input` / `flux:select` bound with `wire:model` render the Laravel validation message for that property under the field on their own (the page has explicit `@error` blocks only for `firstAccountName` and `csvFile`). I could not read the vendor Flux source from this checkout, so treat this as the expected behavior to verify: the add-form errors use the custom attribute names ("The merchant field is required."), the inline-edit and rename errors use the raw property names ("The editing merchant field is required.", "The renaming account name field is required.").

### 3.1 Header row: account actions (template lines 570-599)

```blade
    <div class="flex items-start justify-between mb-6">
        <x-page-heading eyebrow="Expenses" title="Track & categorize" />

        @if (! $this->accounts->isEmpty())
            <div class="flex items-center gap-2 pt-5" wire:key="account-actions-{{ $isRenamingAccount ? 'renaming' : 'idle' }}">
                @if ($isRenamingAccount)
                    <flux:input
                        wire:model="renamingAccountName"
                        size="sm"
                        wire:keydown.enter="renameAccount"
                        wire:keydown.escape="cancelRename"
                        class="max-w-xs"
                    />
                    <flux:button size="sm" variant="primary" wire:click="renameAccount">{{ __('Save') }}</flux:button>
                    <flux:button size="sm" variant="ghost" wire:click="cancelRename">{{ __('Cancel') }}</flux:button>
                @elseif (is_numeric($selectedAccountId))
                    <flux:button size="sm" variant="ghost" icon="arrow-up-tray" wire:click="openImportModal">
                        {{ __('Import CSV') }}
                    </flux:button>
                    <flux:dropdown>
                        <flux:button size="sm" variant="ghost" icon="ellipsis-horizontal" aria-label="{{ __('Account actions') }}" />
                        <flux:menu>
                            <flux:menu.item icon="pencil" wire:click="startRenamingAccount">{{ __('Rename account') }}</flux:menu.item>
                            <flux:menu.item icon="trash" variant="danger" wire:click="confirmRemoveAccount">{{ __('Delete account') }}</flux:menu.item>
                        </flux:menu>
                    </flux:dropdown>
                @endif
            </div>
        @endif
    </div>
```

User-visible copy and controls:

- Shown only when at least one account exists. The wrapper `wire:key` changes between `account-actions-renaming` and `account-actions-idle` so the input is re-created when rename starts.
- Rename mode (`isRenamingAccount`): a small text input bound to `renamingAccountName` (Enter saves, Escape cancels, `max-w-xs`), buttons "Save" (primary) and "Cancel" (ghost). The Import button and the menu are hidden while renaming. The input is focused and its text selected by JS (`input[wire\:model=renamingAccountName]`, `.select()` after 50 ms) on `addAccount` and `startRenamingAccount`.
- Otherwise, ONLY on an account tab (`is_numeric($selectedAccountId)`): ghost button "Import CSV" (icon `arrow-up-tray`) and an icon-only dropdown trigger (`ellipsis-horizontal`) with `aria-label="Account actions"`. Menu items: "Rename account" (icon `pencil`), "Delete account" (icon `trash`, danger variant).
- On the All, Uncategorized and category tabs the header shows NO controls at all (no account name, no Import CSV, no menu). The page does not display the selected account's name anywhere except as the active tab label.
- aria-labels in this block: "Account actions" only.

### 3.2 First-account setup card (lines 601-622)

```blade
    @if ($this->accounts->isEmpty())
        {{-- First account setup --}}
        <div class="rounded-2xl border border-vault-card-bd bg-vault-card p-10 text-center">
            <div class="font-display text-vault-text mb-2" style="font-size: 22px; font-weight: 300;">{{ __('Get started') }}</div>
            <div class="text-vault-textsub mb-6" style="font-size: 13px;">{{ __('Create your first expense account to start tracking spending.') }}</div>

            <div class="flex items-end justify-center gap-2 max-w-sm mx-auto">
                <div class="flex-1">
                    <flux:input
                        wire:model="firstAccountName"
                        size="sm"
                        :placeholder="__('e.g. Chase Checking')"
                        wire:keydown.enter="createFirstAccount"
                    />
                </div>
                <flux:button variant="primary" size="sm" wire:click="createFirstAccount">{{ __('Create') }}</flux:button>
            </div>
            @error('firstAccountName')
                <div class="text-vault-red mt-2" style="font-size: 12px;">{{ $message }}</div>
            @enderror
        </div>
    @else
```

- Replaces everything between the header and the modals when `accounts` is empty (no totals, tabs, form or list; the import modal is inside the other branch so it does not render).
- Copy: "Get started"; "Create your first expense account to start tracking spending."; input placeholder "e.g. Chase Checking" (Enter submits); button "Create" (primary). Error text for `firstAccountName` appears in red under the input (default Laravel wording, "The first account name field is required.").
- No aria-labels. No `autofocus`.

### 3.3 Monthly summary card (lines 624-653)

```blade
    {{-- Monthly summary card --}}
    <div class="rounded-2xl border border-vault-card-bd bg-vault-card mb-5" style="padding: 22px 26px;">
        <div class="flex items-start justify-between flex-wrap gap-4">
            <div>
                <div class="eyebrow text-vault-muted">{{ $monthLabel }}</div>
                <div class="font-display text-vault-text mt-1.5" style="font-size: 32px; font-weight: 300; line-height: 1;">
                    ${{ format_cents($this->monthlyTotal, 2) }}
                </div>
            </div>

            @if ($this->monthlyTotal > 0)
                <div class="flex flex-wrap gap-2.5 justify-end">
                    @foreach (SpendingCategory::spendingCases() as $cat)
                        @php $catTotal = $this->categoryTotals[$cat->value] ?? 0; @endphp
                        @if ($catTotal > 0)
                            @php $catColor = $cat->vaultColor(); @endphp
                            <button
                                wire:click="$set('selectedAccountId', 'category:{{ $cat->value }}')"
                                class="text-center transition hover:brightness-110"
                                style="background: color-mix(in srgb, {{ $catColor }} 12%, transparent); border: 1px solid color-mix(in srgb, {{ $catColor }} 28%, transparent); border-radius: 8px; padding: 8px 14px; min-width: 110px;"
                            >
                                <div style="font-size: 10px; font-weight: 600; color: {{ $catColor }}; letter-spacing: 0.04em;">{{ $cat->label() }}</div>
                                <div class="font-display text-vault-text mt-0.5" style="font-size: 16px; font-weight: 300;">${{ format_cents($catTotal) }}</div>
                            </button>
                        @endif
                    @endforeach
                </div>
            @endif
        </div>
    </div>
```

- Always shown when accounts exist, on every tab, for the tab's filter (see §2.2).
- Eyebrow = `$monthLabel` (`F Y`, current month). Big number = `$` + `format_cents(monthlyTotal, 2)`, i.e. two decimals with thousands separators: `$0.00`, `$1,234.50`.
- Category chips only when `monthlyTotal > 0`, one per spending case (4 cases, order Fixed Costs, Investments, Savings, Guilt-Free) whose month total is `> 0`; label = category label, value = `$` + `format_cents(total)` (WHOLE dollars, rounded, e.g. `$1,235`). A chip is a button that sets the tab to `category:<value>` (it leaves the current account tab; the category view spans all accounts). The Ignored category never has a chip.
- No aria-labels (the chips' accessible name is their text).

### 3.4 Previous months (lines 655-691)

```blade
    {{-- Previous months toggle --}}
    @if (count($this->monthlyHistory) > 0)
        <div class="mb-5">
            <button
                wire:click="$toggle('showMonthlyHistory')"
                class="flex items-center gap-1.5 text-vault-textsub hover:text-vault-text transition-colors"
                style="font-size: 12px;"
            >
                <flux:icon.chevron-right class="size-3.5 transition-transform {{ $showMonthlyHistory ? 'rotate-90' : '' }}" />
                {{ __('Previous months') }}
            </button>

            @if ($showMonthlyHistory)
                <div class="mt-3 flex flex-col gap-2.5">
                    @foreach ($this->monthlyHistory as $month)
                        <div class="rounded-2xl border border-vault-card-bd bg-vault-card" style="padding: 14px 22px;">
                            <div class="flex items-center justify-between flex-wrap gap-3">
                                <span class="text-vault-textsub" style="font-size: 13px;">{{ $month['label'] }}</span>
                                <div class="flex items-center gap-3 flex-wrap">
                                    <div class="flex flex-wrap gap-2">
                                        @foreach ($month['categories'] as $catValue => $catTotal)
                                            @php
                                                $cat = SpendingCategory::from($catValue);
                                                $cc = $cat->vaultColor();
                                            @endphp
                                            <span style="font-size: 10px; padding: 3px 8px; border-radius: 5px; background: color-mix(in srgb, {{ $cc }} 12%, transparent); color: {{ $cc }};">{{ $cat->label() }}: ${{ format_cents($catTotal) }}</span>
                                        @endforeach
                                    </div>
                                    <span class="font-display text-vault-text" style="font-size: 16px; font-weight: 300;">${{ format_cents($month['total']) }}</span>
                                </div>
                            </div>
                        </div>
                    @endforeach
                </div>
            @endif
        </div>
    @endif
```

- Rendered only when `monthlyHistory` is non-empty. A text button "Previous months" with a chevron-right icon that rotates 90 degrees when open; `wire:click="$toggle('showMonthlyHistory')"`. Collapsed by default; the flag persists across tab changes.
- When open: one card per past month, newest first: label (`F Y`, e.g. "November 2026"), then chips `"<Category label>: $<format_cents(total)>"` (whole dollars; only categories with total > 0), then the month total `$` + `format_cents(total)` (whole dollars). Not clickable. Month cards are not paginated.
- Computation respects the current tab filter; so on an account tab it shows that account's history, on Uncategorized it is empty (so the toggle hides).
- No aria-labels, no `aria-expanded`.

### 3.5 Tabs (lines 693-733)

```blade
    {{-- Account tabs --}}
    <div class="flex flex-wrap items-center mb-4 border-b border-vault-card-bd">
        <button
            wire:click="$set('selectedAccountId', 'all')"
            class="transition-all"
            style="padding: 8px 18px; font-size: 12px; font-weight: 500; border-bottom: 2px solid {{ $selectedAccountId === 'all' ? 'var(--color-vault-accent)' : 'transparent' }}; color: {{ $selectedAccountId === 'all' ? 'var(--color-vault-text)' : 'var(--color-vault-muted)' }};"
        >{{ __('All') }}</button>

        @foreach ($this->accounts as $account)
            @php $isActive = $selectedAccountId === (string) $account->id; @endphp
            <button
                wire:click="$set('selectedAccountId', '{{ $account->id }}')"
                wire:key="tab-{{ $account->id }}"
                class="transition-all"
                style="padding: 8px 18px; font-size: 12px; font-weight: 500; border-bottom: 2px solid {{ $isActive ? 'var(--color-vault-accent)' : 'transparent' }}; color: {{ $isActive ? 'var(--color-vault-text)' : 'var(--color-vault-muted)' }};"
            >{{ $account->name }}</button>
        @endforeach

        @if ($this->uncategorizedCount > 0)
            @php $uncatActive = $selectedAccountId === 'uncategorized'; @endphp
            <button
                wire:click="$set('selectedAccountId', 'uncategorized')"
                class="transition-all"
                style="padding: 8px 18px; font-size: 12px; font-weight: 500; border-bottom: 2px solid {{ $uncatActive ? 'var(--color-vault-warm)' : 'transparent' }}; color: {{ $uncatActive ? 'var(--color-vault-warm)' : 'var(--color-vault-warm)' }};"
            >{{ __('Uncategorized') }} ({{ $this->uncategorizedCount }})</button>
        @endif

        @if ($activeCategory)
            <button
                class="transition-all"
                style="padding: 8px 18px; font-size: 12px; font-weight: 500; border-bottom: 2px solid {{ $activeCategory->vaultColor() }}; color: {{ $activeCategory->vaultColor() }};"
            >{{ $activeCategory->label() }}</button>
        @endif

        <button
            wire:click="addAccount"
            class="ml-auto transition-colors hover:!text-vault-textsub"
            style="padding: 8px 14px; font-size: 11px; color: var(--color-vault-muted);"
            aria-label="{{ __('Add account') }}"
        >+ {{ __('New account') }}</button>
    </div>
```

Tabs, left to right:

1. "All" (always).
2. One per account, label = account name, ordered by name (binary collation), `wire:key="tab-<id>"`.
3. "Uncategorized (N)" shown only when `uncategorizedCount > 0` (N is the GLOBAL count, not filtered by tab or account); warm color always, bottom border only when active.
4. A transient category tab, shown only while `selectedAccountId` is `category:<value>` with a valid enum value: a non-clickable button (no `wire:click`) with the category label in its color and a colored bottom border. It is the only way to see you are on a category tab; to leave, click another tab. There is no way to reach `category:ignored` from the UI (no chip for it), though the code would render it.
5. Pushed right: "+ New account" (button text is `+ ` then "New account"), calling `addAccount`.

- Active tab = accent bottom border (2px) and text color `vault-text`; inactive = transparent border and muted text. Active rule: `selectedAccountId === 'all'` or `=== (string) $account->id`.
- Clicking any tab does `$set('selectedAccountId', ...)`, a client-side change, so `updatedSelectedAccountId` fires (reset paging, cancel edit and rename).
- aria-labels: the "+ New account" button has `aria-label="Add account"` (this REPLACES its visible text "New account" as the accessible name). The other tabs have none (no `role="tab"`, no `aria-selected`).

### 3.6 Uncategorized warning bar (lines 735-747)

```blade
    {{-- Uncategorized warning --}}
    @if ($this->uncategorizedCount > 0 && $selectedAccountId !== 'uncategorized')
        <div class="mb-4 flex items-center gap-2 rounded-lg" style="padding: 8px 16px; background: color-mix(in srgb, var(--color-vault-warm) 8%, transparent); border: 1px solid color-mix(in srgb, var(--color-vault-warm) 25%, transparent);">
            <span class="text-vault-warm" style="font-size: 12px;">
                {{ trans_choice(':count expense needs categorizing|:count expenses need categorizing', $this->uncategorizedCount, ['count' => $this->uncategorizedCount]) }}
            </span>
            <button
                wire:click="$set('selectedAccountId', 'uncategorized')"
                class="text-vault-warm underline hover:brightness-110"
                style="font-size: 12px; font-weight: 500;"
            >{{ __('Review') }}</button>
        </div>
    @endif
```

- Shown when `uncategorizedCount > 0` and the tab is not `uncategorized` (so on All, account and category tabs). Copy via `trans_choice`: "1 expense needs categorizing" / "N expenses need categorizing" (N = global count), then a link-style button "Review" that selects the Uncategorized tab. (Test asserts "1 expense needs categorizing".)

### 3.7 Add expense form (lines 749-793)

```blade
    {{-- Add expense form --}}
    @if ($selectedAccountId !== 'uncategorized')
    <div class="rounded-2xl border border-vault-card-bd bg-vault-card mb-3" style="padding: 14px 18px;">
        <div class="eyebrow text-vault-muted mb-2.5">{{ __('Add expense') }}</div>
        <form wire:submit="addExpense" class="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:items-end gap-2" x-init="if (! $wire.newDate) { const d = new Date(); $wire.newDate = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }">
            @if (! is_numeric($selectedAccountId))
                <div class="min-w-0 lg:flex-1">
                    <flux:select wire:model="newAccountId" size="sm">
                        <option value="">{{ __('Account') }}</option>
                        @foreach ($this->accounts as $account)
                            <option value="{{ $account->id }}">{{ $account->name }}</option>
                        @endforeach
                    </flux:select>
                </div>
            @endif

            <div class="min-w-0 lg:flex-1">
                <flux:input wire:model="newDate" type="date" size="sm" />
            </div>

            <div class="min-w-0 lg:flex-[2]">
                <flux:input wire:model.blur="newMerchant" :placeholder="__('Merchant')" size="sm" />
            </div>

            <div class="min-w-0 lg:flex-1">
                <flux:select wire:model="newCategory" size="sm">
                    <option value="">{{ __('Category') }}</option>
                    @foreach (SpendingCategory::cases() as $cat)
                        <option value="{{ $cat->value }}">{{ $cat->label() }}</option>
                    @endforeach
                </flux:select>
            </div>

            <div class="min-w-0 lg:flex-1">
                <flux:input wire:model="newAmount" type="text" inputmode="decimal" :placeholder="__('0.00')" size="sm">
                    <x-slot:prefix>$</x-slot:prefix>
                </flux:input>
            </div>

            <flux:button variant="primary" size="sm" type="submit" class="shrink-0">
                {{ __('Add') }}
            </flux:button>
        </form>
    </div>
    @endif
```

- Hidden entirely on the Uncategorized tab. Shown on All, account and category tabs.
- Eyebrow "Add expense". Fields in order: Account select (only when the tab is NOT an account tab: first option "Account" with empty value, then all accounts by name), date (native `type="date"`), Merchant (placeholder "Merchant"; `wire:model.blur`, so the category fill happens on blur), Category select (first option "Category" with empty value, then all 5 categories via `cases()` including Ignored, in enum order), Amount (text, `inputmode="decimal"`, placeholder "0.00", with a `$` prefix), submit button "Add" (primary).
- Submit: `wire:submit="addExpense"` (Enter in any field submits). On an account tab the account is implied by the tab.
- Date default: the form's `x-init` runs `if (! $wire.newDate) {...}` and sets `newDate` to TODAY in the BROWSER's local timezone as `YYYY-MM-DD`, only when `newDate` is empty. After a successful add the date stays (so repeated entries keep the same date) and the account stays.
- The category does not get preselected by the active category tab.
- aria-labels: none (the inputs rely on placeholders; no `<label>` elements).

### 3.8 Expense list card (lines 795-952)

```blade
    {{-- Expense list card --}}
    <div class="rounded-2xl border border-vault-card-bd bg-vault-card overflow-hidden">
        @if ($this->expenses->isNotEmpty())
            {{-- Header row --}}
            <div class="hidden lg:grid border-b border-vault-card-bd" style="grid-template-columns: 1fr 120px 130px 100px 70px; gap: 12px; padding: 12px 26px;">
                <span class="eyebrow text-vault-muted">{{ __('Merchant') }}</span>
                <span class="eyebrow text-vault-muted">{{ __('Account') }}</span>
                <span class="eyebrow text-vault-muted">{{ __('Category') }}</span>
                <span class="eyebrow text-vault-muted text-right">{{ __('Amount') }}</span>
                <span></span>
            </div>
        @endif

        @forelse ($this->expenses as $i => $expense)
            @php
                $catColor = $expense->category?->vaultColor() ?? '#9aad9e';
                $firstLetter = mb_strtoupper(mb_substr($expense->merchant ?: '?', 0, 1));
                $hasCategory = (bool) $expense->category;
            @endphp
            <div
                wire:key="expense-{{ $expense->id }}-{{ $selectedAccountId === 'uncategorized' ? 'uncat' : 'display' }}"
                x-data="{ removing: false }"
                :class="removing && 'opacity-0 max-h-0 !py-0 overflow-hidden !border-transparent'"
                class="group transition-all duration-300 {{ $i > 0 ? 'border-t border-vault-card-bd' : '' }}"
            >
                @if ($editingExpenseId === $expense->id)
                    {{-- Inline edit mode --}}
                    <div class="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:items-end gap-2" style="padding: 12px 26px;">
                        <div class="min-w-0 lg:flex-1">
                            <flux:select wire:model="editingAccountId" size="sm">
                                @foreach ($this->accounts as $account)
                                    <option value="{{ $account->id }}">{{ $account->name }}</option>
                                @endforeach
                            </flux:select>
                        </div>
                        <div class="min-w-0 lg:flex-1">
                            <flux:input wire:model="editingDate" type="date" size="sm" wire:keydown.enter="updateExpense" />
                        </div>
                        <div class="min-w-0 lg:flex-[2]">
                            <flux:input wire:model="editingMerchant" size="sm" :placeholder="__('Merchant')" wire:keydown.enter="updateExpense" />
                        </div>
                        <div class="min-w-0 lg:flex-1">
                            <flux:select wire:model="editingCategory" size="sm">
                                @foreach (SpendingCategory::cases() as $cat)
                                    <option value="{{ $cat->value }}">{{ $cat->label() }}</option>
                                @endforeach
                            </flux:select>
                        </div>
                        <div class="min-w-0 lg:flex-1">
                            <flux:input wire:model="editingAmount" type="text" inputmode="decimal" size="sm" :placeholder="__('0.00')" wire:keydown.enter="updateExpense">
                                <x-slot:prefix>$</x-slot:prefix>
                            </flux:input>
                        </div>
                        <flux:button size="sm" variant="primary" wire:click="updateExpense" class="shrink-0">{{ __('Save') }}</flux:button>
                        <flux:button size="sm" variant="ghost" wire:click="cancelEdit" class="shrink-0">{{ __('Cancel') }}</flux:button>
                    </div>
                @elseif ($hasCategory)
                    {{-- Categorized: grid layout matching header --}}
                    <div class="grid items-center" style="grid-template-columns: 1fr 120px 130px 100px 70px; gap: 12px; padding: 11px 26px;">
                        <div class="flex items-center gap-2.5 min-w-0">
                            <div class="flex items-center justify-center shrink-0" style="width: 32px; height: 32px; border-radius: 7px; background: color-mix(in srgb, {{ $catColor }} 14%, transparent);">
                                <span style="font-size: 12px; font-weight: 600; color: {{ $catColor }};">{{ $firstLetter }}</span>
                            </div>
                            <div class="min-w-0">
                                <div class="text-vault-text truncate" style="font-size: 13px;">{{ $expense->merchant }}</div>
                                <div class="text-vault-muted" style="font-size: 10px;">{{ $expense->date->format('M j, Y') }}</div>
                            </div>
                        </div>

                        <span class="text-vault-textsub truncate" style="font-size: 11px;">{{ $expense->expenseAccount->name }}</span>

                        <div class="min-w-0">
                            <flux:dropdown>
                                <button
                                    type="button"
                                    class="hover:brightness-110 transition cursor-pointer"
                                    aria-label="{{ __('Change category') }}"
                                    style="font-size: 10px; padding: 4px 9px; border-radius: 5px; background: color-mix(in srgb, {{ $catColor }} 14%, transparent); color: {{ $catColor }}; border: 1px solid color-mix(in srgb, {{ $catColor }} 28%, transparent);"
                                >{{ $expense->category->label() }}</button>
                                <flux:menu>
                                    @foreach (SpendingCategory::cases() as $cat)
                                        @if ($cat !== $expense->category)
                                            <flux:menu.item wire:click="changeCategory({{ $expense->id }}, '{{ $cat->value }}')">
                                                <span style="display: inline-block; width: 8px; height: 8px; border-radius: 2px; background: {{ $cat->vaultColor() }}; margin-right: 8px;"></span>
                                                {{ $cat->label() }}
                                            </flux:menu.item>
                                        @endif
                                    @endforeach
                                </flux:menu>
                            </flux:dropdown>
                        </div>

                        <span class="text-vault-text text-right" style="font-size: 13px; font-weight: 500;">${{ format_cents($expense->amount, 2) }}</span>

                        <div class="flex items-center justify-end gap-0.5">
                            <div class="opacity-0 group-hover:opacity-100 transition">
                                <flux:button size="xs" variant="ghost" icon="pencil" wire:click="editExpense({{ $expense->id }})" aria-label="{{ __('Edit expense') }}" />
                            </div>
                            <div class="opacity-0 group-hover:opacity-100 transition">
                                <flux:button size="xs" variant="ghost" icon="trash" wire:click="confirmRemoveExpense({{ $expense->id }})" aria-label="{{ __('Remove expense') }}" />
                            </div>
                        </div>
                    </div>
                @else
                    {{-- Uncategorized: flex layout with categorize buttons --}}
                    <div class="flex items-center gap-3 flex-wrap" style="padding: 11px 26px;">
                        <div class="flex items-center gap-2.5 min-w-0 flex-1">
                            <div class="flex items-center justify-center shrink-0" style="width: 32px; height: 32px; border-radius: 7px; background: color-mix(in srgb, var(--color-vault-warm) 14%, transparent);">
                                <span class="text-vault-warm" style="font-size: 12px; font-weight: 600;">{{ $firstLetter }}</span>
                            </div>
                            <div class="min-w-0">
                                <div class="flex items-center gap-2">
                                    <span class="text-vault-text truncate" style="font-size: 13px;">{{ $expense->merchant }}</span>
                                    <span class="text-vault-muted hidden sm:inline truncate" style="font-size: 10px;">{{ $expense->expenseAccount->name }}</span>
                                </div>
                                <div class="text-vault-muted" style="font-size: 10px;">{{ $expense->date->format('M j, Y') }}</div>
                            </div>
                        </div>

                        <span class="text-vault-text shrink-0" style="font-size: 13px; font-weight: 500;">${{ format_cents($expense->amount, 2) }}</span>

                        <div class="flex flex-wrap gap-1 shrink-0">
                            @foreach (SpendingCategory::cases() as $cat)
                                @php $cc = $cat->vaultColor(); @endphp
                                <button
                                    @if ($selectedAccountId === 'uncategorized')
                                        x-on:click="removing = true; setTimeout(() => $wire.categorizeExpense({{ $expense->id }}, '{{ $cat->value }}'), 300)"
                                    @else
                                        wire:click="categorizeExpense({{ $expense->id }}, '{{ $cat->value }}')"
                                    @endif
                                    aria-label="{{ __('Categorize as :category', ['category' => $cat->label()]) }}"
                                    class="hover:brightness-110 transition"
                                    style="font-size: 10px; padding: 4px 9px; border-radius: 5px; background: color-mix(in srgb, {{ $cc }} 14%, transparent); color: {{ $cc }}; border: 1px solid color-mix(in srgb, {{ $cc }} 28%, transparent);"
                                >{{ $cat->label() }}</button>
                            @endforeach
                        </div>

                        <flux:button size="xs" variant="ghost" icon="trash" wire:click="confirmRemoveExpense({{ $expense->id }})" aria-label="{{ __('Remove expense') }}" />
                    </div>
                @endif
            </div>
        @empty
            <div class="flex flex-col items-center justify-center text-center" style="padding: 56px 26px; gap: 12px;">
                <div class="flex items-center justify-center" style="width: 44px; height: 44px; border-radius: 10px; background: color-mix(in srgb, var(--color-vault-muted) 12%, transparent);">
                    <flux:icon.banknotes class="size-5 text-vault-muted" />
                </div>
                <div>
                    @if ($selectedAccountId === 'uncategorized')
                        <div class="font-display text-vault-text" style="font-size: 18px; font-weight: 300;">{{ __('All caught up') }}</div>
                        <div class="text-vault-textsub mt-1" style="font-size: 12px;">{{ __('No uncategorized expenses.') }}</div>
                    @else
                        <div class="font-display text-vault-text" style="font-size: 18px; font-weight: 300;">{{ __('No expenses yet') }}</div>
                        <div class="text-vault-textsub mt-1" style="font-size: 12px;">{{ __('Add one above to start tracking.') }}</div>
                    @endif
                </div>
            </div>
        @endforelse
    </div>
```

Container: one card; `overflow-hidden`; rows separated by a top border except the first.

**Column header** (lines 797-806): rendered when the list is non-empty, hidden below the `lg` breakpoint (`hidden lg:grid`). Columns (`1fr 120px 130px 100px 70px`): "Merchant", "Account", "Category", "Amount" (right-aligned), and an empty one. Note the header shows even if every visible row is uncategorized (those rows use a different layout that does not line up with it).

**Row wrapper** (lines 814-819): `wire:key="expense-<id>-uncat"` on the Uncategorized tab and `...-display` elsewhere (forces re-render when switching), Alpine `x-data="{ removing: false }"` and a `:class` that fades the row out (`opacity-0 max-h-0 ... overflow-hidden`, 300 ms transition) when `removing` is true. Row color/letter: `$catColor` = category color or `#9aad9e`; `$firstLetter` = first character of the merchant, uppercased (`mb_strtoupper(mb_substr(merchant ?: '?', 0, 1))`; an empty or `"0"` merchant gives "?").

Three variants of a row, chosen in this order:

1. **Editing** (`$editingExpenseId === $expense->id`), any category state: a responsive form row with: account select (all accounts by name, no blank option), date input (`type="date"`, Enter saves), Merchant input (placeholder "Merchant", Enter saves), Category select (all 5 categories, NO blank option), Amount input (text, `inputmode="decimal"`, placeholder "0.00", `$` prefix, Enter saves), buttons "Save" (primary, `updateExpense`) and "Cancel" (ghost, `cancelEdit`). Date, merchant and amount accept Enter to save; account and category selects do not.
2. **Categorized** (category not null; includes Ignored): grid row with the same column template as the header, at all breakpoints. Columns: avatar square with the merchant's first letter in the category color, merchant (13px, truncated) over the date `M j, Y` (10px, muted); the account name (11px, truncated); a category chip (a `flux:dropdown`): a button with `aria-label="Change category"` showing the category label in its color; its menu lists the OTHER four categories (the current one is omitted; Ignored included when it is not the current) each with a color square and label, calling `changeCategory(id, value)`; the amount `$` + `format_cents(amount, 2)` right-aligned (two decimals; e.g. `$1,234.50`); then two icon buttons, a pencil `aria-label="Edit expense"` (`editExpense`) and a trash `aria-label="Remove expense"` (`confirmRemoveExpense`), both invisible (`opacity-0`) until the ROW is hovered (`group-hover:opacity-100`; keyboard focus does not reveal them).
3. **Uncategorized** (category null): flex row: avatar in the warm color, merchant plus the account name (hidden below `sm`) and date `M j, Y` underneath; the amount `$` + `format_cents(amount, 2)`; a wrap of FIVE category buttons (all `cases()`, so Ignored is included), each `aria-label="Categorize as <Category label>"` (e.g. "Categorize as Guilt-Free") with the label as text in the category color; then a trash icon button `aria-label="Remove expense"` that is ALWAYS visible (not hover-gated). There is no edit button on this variant, so an uncategorized expense cannot be edited until it has a category.
   - On the Uncategorized tab the category buttons use Alpine: `x-on:click="removing = true; setTimeout(() => $wire.categorizeExpense(id, 'value'), 300)"` (fade the row out, then call the server 300 ms later). On every other tab they use plain `wire:click="categorizeExpense(id, 'value')"` with no animation. Either way the bulk-categorize prompt can then open.
   - The test `uncategorized tab category buttons do not have wire:confirm...` asserts that on the Uncategorized tab the HTML contains `categorizeExpense(<id>, '<value>')` for every one of the 5 categories, contains no `wire:confirm`, and contains `confirmRemoveExpense(<id>)`.

**Empty states** (lines 936-951), inside the same card via `@forelse ... @empty` (no column header then): a 44px muted icon tile (`banknotes` icon), then copy by tab:

- Tab `uncategorized`: "All caught up" over "No uncategorized expenses."
- Every other tab (including an account with no expenses, a category tab with none, and an empty database with accounts): "No expenses yet" over "Add one above to start tracking." (even on a category tab, where nothing is "added above" for that category).

### 3.9 Load more / infinite scroll (lines 954-962)

```blade
    {{-- Infinite scroll sentinel --}}
    @if ($this->hasMore)
        <div wire:intersect="loadMore" class="flex items-center justify-center gap-2 py-5">
            <span class="inline-block size-2 rounded-full animate-pulse" style="background: var(--color-vault-accent); animation-delay: 0ms;"></span>
            <span class="inline-block size-2 rounded-full animate-pulse" style="background: var(--color-vault-accent); animation-delay: 150ms;"></span>
            <span class="inline-block size-2 rounded-full animate-pulse" style="background: var(--color-vault-accent); animation-delay: 300ms;"></span>
            <span class="text-vault-muted ml-2" style="font-size: 11px; letter-spacing: 0.06em;">{{ __('Loading more') }}</span>
        </div>
    @endif
```

- Shown when `hasMore` (the tab has more rows than `perPage`). `wire:intersect="loadMore"`: Livewire calls `loadMore` when the sentinel scrolls into view. Three pulsing accent dots and the text "Loading more" (11px, letter-spaced). There is no button fallback and no "end of list" message. Each call adds 25 rows; `perPage` only resets when the tab changes client-side.
- Edit state and the modals are not affected. No aria-labels or `aria-live`.

### 3.10 CSV import modal (lines 964-1148)

```blade
    {{-- CSV Import Modal --}}
    <flux:modal wire:model="showImportModal" class="max-w-2xl">
        <div class="flex flex-col gap-5">
            <div>
                <div class="eyebrow text-vault-muted mb-2">{{ __('CSV import') }}</div>
                <div class="font-display text-vault-text" style="font-size: 22px; font-weight: 300; line-height: 1.2;">{{ __('Import expenses') }}</div>
            </div>

            @if (empty($parsedRows) && empty($matchedExpenses))
                {{-- Phase 1: Upload --}}
                <div class="flex flex-col gap-4">
                    @if (! $importAccountId)
                        <flux:select wire:model="importAccountId" :label="__('Import into account')" size="sm">
                            <option value="">{{ __('Select account...') }}</option>
                            @foreach ($this->accounts as $account)
                                <option value="{{ $account->id }}">{{ $account->name }}</option>
                            @endforeach
                        </flux:select>
                    @else
                        @php $importAccount = $this->accounts->firstWhere('id', $importAccountId); @endphp
                        <div class="text-vault-textsub" style="font-size: 13px;">
                            {{ __('Importing into') }} <span class="text-vault-text font-medium">{{ $importAccount?->name }}</span>
                        </div>
                    @endif

                    <div>
                        <div class="text-vault-textsub mb-2" style="font-size: 12px;">{{ __('Upload a CSV file with columns for Date, Description, and Amount.') }}</div>
                        <label class="block rounded-xl cursor-pointer transition" style="border: 1px dashed var(--color-vault-input-bd); background: var(--color-vault-input); padding: 18px;">
                            <input type="file" wire:model="csvFile" accept=".csv,.txt" class="hidden" />
                            <div class="flex items-center gap-3">
                                <flux:icon.arrow-up-tray class="size-5 text-vault-textsub" />
                                <div class="flex-1 min-w-0">
                                    <div class="text-vault-text" style="font-size: 13px;">{{ __('Choose a CSV file') }}</div>
                                    <div class="text-vault-muted truncate" style="font-size: 11px;">
                                        {{ $csvFile?->getClientOriginalName() ?? __('Drag and drop or click to browse') }}
                                    </div>
                                </div>
                                <span class="text-vault-accent" style="font-size: 11px; font-weight: 600; letter-spacing: 0.06em;">{{ __('BROWSE') }}</span>
                            </div>
                        </label>
                        @error('csvFile') <div class="text-vault-red mt-2" style="font-size: 12px;">{{ $message }}</div> @enderror
                    </div>

                    <div wire:loading wire:target="csvFile" class="text-vault-textsub" style="font-size: 12px;">
                        {{ __('Uploading and parsing...') }}
                    </div>

                    @if ($importFeedback)
                        <div class="flex items-center gap-2 rounded-lg" style="padding: 10px 14px; background: color-mix(in srgb, var(--color-vault-warm) 8%, transparent); border: 1px solid color-mix(in srgb, var(--color-vault-warm) 25%, transparent);">
                            <flux:icon.exclamation-triangle class="size-4 text-vault-warm shrink-0" />
                            <span class="text-vault-warm" style="font-size: 12px;">{{ $importFeedback }}</span>
                        </div>
                    @endif

                    <div class="flex justify-end">
                        <flux:button variant="ghost" wire:click="cancelImport">{{ __('Cancel') }}</flux:button>
                    </div>
                </div>
            @else
                {{-- Phase 2: Preview & select --}}
                @php $totalSelected = count($selectedRows) + count($selectedMatches); @endphp

                <div class="text-vault-textsub" style="font-size: 12px;">
                    @if (count($matchedExpenses) > 0 && count($parsedRows) > 0)
                        {{ __(':matchCount matched, :newCount new transactions found.', ['matchCount' => count($matchedExpenses), 'newCount' => count($parsedRows)]) }}
                    @elseif (count($matchedExpenses) > 0)
                        {{ __(':matchCount matched transactions found.', ['matchCount' => count($matchedExpenses)]) }}
                    @else
                        {{ __(':count new transactions found.', ['count' => count($parsedRows)]) }}
                    @endif
                </div>

                {{-- Matched transactions section --}}
                @if (count($matchedExpenses) > 0)
                    <div class="flex flex-col gap-2">
                        <div class="eyebrow text-vault-muted">{{ __('Matched to your entries') }}</div>

                        <div class="max-h-48 overflow-y-auto rounded-xl border border-vault-card-bd">
                            <table class="w-full">
                                <thead class="sticky top-0" style="background: var(--color-vault-card-hov);">
                                    <tr>
                                        <th class="w-8" style="padding: 8px;"></th>
                                        <th class="text-left eyebrow text-vault-muted" style="padding: 8px;">{{ __('Your entry') }}</th>
                                        <th class="w-6" style="padding: 8px;"></th>
                                        <th class="text-left eyebrow text-vault-muted" style="padding: 8px;">{{ __('CSV transaction') }}</th>
                                        <th class="text-right eyebrow text-vault-muted" style="padding: 8px;">{{ __('Amount') }}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    @foreach ($matchedExpenses as $index => $match)
                                        <tr class="border-t border-vault-card-bd {{ in_array($index, $selectedMatches) ? '' : 'opacity-50' }}">
                                            <td style="padding: 8px;">
                                                <input type="checkbox"
                                                    value="{{ $index }}"
                                                    wire:model.live="selectedMatches"
                                                    class="rounded"
                                                    style="border-color: var(--color-vault-input-bd); background: var(--color-vault-input); accent-color: var(--color-vault-accent);"
                                                />
                                            </td>
                                            <td class="truncate max-w-32" style="padding: 8px;">
                                                <span class="text-vault-text" style="font-size: 12px;">{{ $match['expense_merchant'] }}</span>
                                                <span class="text-vault-muted ml-1" style="font-size: 10px;">{{ $match['expense_date'] }}</span>
                                            </td>
                                            <td class="text-center" style="padding: 8px;"><flux:icon.arrow-right class="size-3 text-vault-muted inline" /></td>
                                            <td class="truncate max-w-32" style="padding: 8px;">
                                                <span class="text-vault-text" style="font-size: 12px;">{{ $match['csv_merchant'] }}</span>
                                                <span class="text-vault-muted ml-1" style="font-size: 10px;">{{ $match['csv_date'] }}</span>
                                            </td>
                                            <td class="text-right text-vault-text" style="padding: 8px; font-size: 12px; font-weight: 500;">${{ format_cents($match['amount'], 2) }}</td>
                                        </tr>
                                    @endforeach
                                </tbody>
                            </table>
                        </div>
                    </div>
                @endif

                {{-- New transactions table --}}
                @if (count($parsedRows) > 0)
                    <div class="flex flex-col gap-2">
                        @if (count($matchedExpenses) > 0)
                            <div class="eyebrow text-vault-muted">{{ __('New transactions') }}</div>
                        @endif

                        <div class="max-h-96 overflow-y-auto rounded-xl border border-vault-card-bd">
                            <table class="w-full">
                                <thead class="sticky top-0" style="background: var(--color-vault-card-hov);">
                                    <tr>
                                        <th class="w-8 text-left" style="padding: 8px;">
                                            <input type="checkbox"
                                                {{ count($selectedRows) === count($parsedRows) ? 'checked' : '' }}
                                                wire:click="$set('selectedRows', {{ count($selectedRows) === count($parsedRows) ? '[]' : json_encode(array_keys($parsedRows)) }})"
                                                class="rounded"
                                                style="border-color: var(--color-vault-input-bd); background: var(--color-vault-input); accent-color: var(--color-vault-accent);"
                                            />
                                        </th>
                                        <th class="text-left eyebrow text-vault-muted" style="padding: 8px;">{{ __('Date') }}</th>
                                        <th class="text-left eyebrow text-vault-muted" style="padding: 8px;">{{ __('Merchant') }}</th>
                                        <th class="text-right eyebrow text-vault-muted" style="padding: 8px;">{{ __('Amount') }}</th>
                                        <th class="text-left eyebrow text-vault-muted" style="padding: 8px;">{{ __('Category') }}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    @foreach ($parsedRows as $index => $row)
                                        <tr class="border-t border-vault-card-bd {{ in_array($index, $selectedRows) ? '' : 'opacity-50' }}">
                                            <td style="padding: 8px;">
                                                <input type="checkbox"
                                                    value="{{ $index }}"
                                                    wire:model.live="selectedRows"
                                                    class="rounded"
                                                    style="border-color: var(--color-vault-input-bd); background: var(--color-vault-input); accent-color: var(--color-vault-accent);"
                                                />
                                            </td>
                                            <td class="text-vault-textsub" style="padding: 8px; font-size: 12px;">{{ $row['date'] }}</td>
                                            <td class="text-vault-text truncate max-w-48" style="padding: 8px; font-size: 12px;">{{ $row['merchant'] }}</td>
                                            <td class="text-right text-vault-text" style="padding: 8px; font-size: 12px; font-weight: 500;">${{ format_cents($row['amount'], 2) }}</td>
                                            <td style="padding: 8px;">
                                                @if ($row['category'])
                                                    @php
                                                        $catEnum = SpendingCategory::from($row['category']);
                                                        $cc = $catEnum->vaultColor();
                                                    @endphp
                                                    <span style="font-size: 10px; padding: 3px 8px; border-radius: 5px; background: color-mix(in srgb, {{ $cc }} 14%, transparent); color: {{ $cc }};">{{ $catEnum->label() }}</span>
                                                @else
                                                    <span class="text-vault-muted" style="font-size: 10px; padding: 3px 8px; border-radius: 5px; background: color-mix(in srgb, var(--color-vault-muted) 14%, transparent);">{{ __('Uncategorized') }}</span>
                                                @endif
                                            </td>
                                        </tr>
                                    @endforeach
                                </tbody>
                            </table>
                        </div>
                    </div>
                @endif

                <div class="flex justify-end gap-2">
                    <flux:button variant="ghost" wire:click="cancelImport">{{ __('Cancel') }}</flux:button>
                    <flux:button variant="primary" wire:click="importExpenses" :disabled="$totalSelected === 0">
                        {{ __('Import :count expenses', ['count' => $totalSelected]) }}
                    </flux:button>
                </div>
            @endif
        </div>
    </flux:modal>
    @endif
```

Frame: a `flux:modal wire:model="showImportModal"` (`max-w-2xl`). The whole modal sits INSIDE the `@else` of "accounts empty", so it exists only when there are accounts. Header: eyebrow "CSV import", title "Import expenses".

Phase 1, upload (when BOTH `parsedRows` and `matchedExpenses` are empty, lines 972-1021):

- If `importAccountId` is falsy: a select labeled "Import into account" with first option "Select account..." (empty value) and all accounts. Else a line "Importing into <account name>" (account name in `vault-text` medium weight). Because Import CSV is only offered on account tabs, `importAccountId` is always set when the modal opens and the picker never shows. See §6.
- Hint: "Upload a CSV file with columns for Date, Description, and Amount."
- A dashed drop-zone `<label>` wrapping a hidden `<input type="file" wire:model="csvFile" accept=".csv,.txt" class="hidden">`: icon `arrow-up-tray`, "Choose a CSV file", a sub-line that shows the chosen file's client file name (`$csvFile?->getClientOriginalName()`) or "Drag and drop or click to browse", and "BROWSE" in the accent color. There is NO drag/drop handler anywhere in the markup (no `x-on:drop`, no `wire:drop`), and the input is `display: none`, so only click-to-browse works. See §6.
- Upload error (`@error('csvFile')`) in red under the zone: Laravel's default wording for `mimes`/`max`/`file`/`required` on field "csv file" (e.g. "The csv file field must be a file of type: csv, txt." / "The csv file field must not be greater than 2048 kilobytes.").
- While uploading/parsing (`wire:loading wire:target="csvFile"`): "Uploading and parsing...".
- `importFeedback`, when non-empty: an amber warning box with an exclamation-triangle icon and the text (one of the importer messages in §4).
- Button row: ghost "Cancel" (`cancelImport`) only.

Phase 2, review (when either list is non-empty, lines 1022-1145):

- Summary line (12px): both lists -> ":matchCount matched, :newCount new transactions found." (e.g. "2 matched, 3 new transactions found."); matches only -> ":matchCount matched transactions found."; new only -> ":count new transactions found." No singular forms ("1 new transactions found.").
- Matched section (only when `count($matchedExpenses) > 0`): eyebrow "Matched to your entries"; a table (max height 12rem, scrolls, sticky header) with columns: checkbox (empty header), "Your entry", an arrow icon, "CSV transaction", "Amount" (right). Each row: checkbox `wire:model.live="selectedMatches"` with `value=<index>`; "Your entry" = the manual expense's merchant plus its date as the raw `Y-m-d` string; an arrow-right icon; "CSV transaction" = the CSV merchant plus the raw `Y-m-d` date; Amount = `$` + `format_cents(amount, 2)`. Unchecked rows are dimmed (`opacity-50`). No "select all" for matches.
- New transactions section (only when `count($parsedRows) > 0`): the eyebrow "New transactions" is shown only when there are also matches; a table (max height 24rem, scrolls, sticky header) with: a header checkbox that selects/deselects all (checked when `count(selectedRows) === count(parsedRows)`; click does `$set('selectedRows', [] or all indexes)`), "Date", "Merchant", "Amount" (right), "Category". Each row: checkbox `wire:model.live="selectedRows"`; date as the raw `Y-m-d`; merchant (truncated); `$` + `format_cents(amount, 2)`; Category chip = the guessed category label in its color, or a muted chip "Uncategorized" when null. Unchecked rows dimmed. No per-row category editing.
- Footer: ghost "Cancel", primary "Import :count expenses" where `:count` = selected rows + selected matches (always the plural word: "Import 1 expenses"); disabled when that count is 0.
- aria-labels: none in this modal (the checkboxes have no label or aria-label).

### 3.11 Bulk categorize modal (lines 1150-1183)

```blade
    {{-- Bulk Categorize Confirmation --}}
    <flux:modal wire:model.self="showBulkCategorizeModal" class="min-w-[22rem]">
        @php
            $bulkCat = $bulkCategorizeCategory ? \App\Enums\SpendingCategory::tryFrom($bulkCategorizeCategory) : null;
            $bulkColor = $bulkCat?->vaultColor() ?? '#9aad9e';
        @endphp
        <div class="flex flex-col gap-5">
            <div>
                <div class="eyebrow text-vault-muted mb-2">{{ __('Bulk categorize') }}</div>
                <div class="font-display text-vault-text" style="font-size: 22px; font-weight: 300; line-height: 1.2;">{{ __('Categorize similar expenses?') }}</div>
                <div class="text-vault-textsub mt-3" style="font-size: 13px; line-height: 1.5;">
                    {{ trans_choice(
                        ':count other expense from :merchant is also uncategorized. Categorize it as :category too?|:count other expenses from :merchant are also uncategorized. Categorize them all as :category?',
                        $bulkCategorizeCount,
                        [
                            'count' => $bulkCategorizeCount,
                            'merchant' => $bulkCategorizeMerchant,
                            'category' => $bulkCat?->label() ?? '',
                        ]
                    ) }}
                </div>
                @if ($bulkCat)
                    <div class="mt-3 inline-flex items-center" style="gap: 6px; padding: 4px 10px; border-radius: 6px; background: color-mix(in srgb, {{ $bulkColor }} 14%, transparent); border: 1px solid color-mix(in srgb, {{ $bulkColor }} 28%, transparent);">
                        <span class="rounded-sm" style="width: 8px; height: 8px; background: {{ $bulkColor }};"></span>
                        <span style="font-size: 11px; color: {{ $bulkColor }}; font-weight: 500;">{{ $bulkCat->label() }}</span>
                    </div>
                @endif
            </div>
            <div class="flex justify-end gap-2">
                <flux:button variant="ghost" wire:click="cancelBulkCategorize">{{ __('No thanks') }}</flux:button>
                <flux:button variant="primary" wire:click="bulkCategorize">{{ __('Categorize all') }}</flux:button>
            </div>
        </div>
    </flux:modal>
```

- Opened by `categorizeExpense` when other uncategorized expenses share the merchant. `wire:model.self` (the flag toggles only when the modal itself is closed, not by its children). `min-w-[22rem]`. Declared OUTSIDE the "no accounts" `@if`.
- Copy: eyebrow "Bulk categorize"; title "Categorize similar expenses?"; body via `trans_choice` on `bulkCategorizeCount`:
  - 1: ":count other expense from :merchant is also uncategorized. Categorize it as :category too?" (e.g. "1 other expense from Starbucks is also uncategorized. Categorize it as Guilt-Free too?")
  - other: ":count other expenses from :merchant are also uncategorized. Categorize them all as :category?"
  - The category label is passed as `''` when the stored category is invalid. A category pill (color square plus label) below the text when the category is valid.
- Buttons: ghost "No thanks" (`cancelBulkCategorize`), primary "Categorize all" (`bulkCategorize`). No aria-labels. The merchant is shown as plain text in a sentence (not escaped specially beyond Blade's `{{ }}`).

### 3.12 Remove expense modal (lines 1185-1200)

```blade
    {{-- Delete Expense Confirmation --}}
    <flux:modal wire:model.self="confirmingDeleteExpenseId" class="min-w-[22rem]">
        <div class="flex flex-col gap-5">
            <div>
                <div class="eyebrow text-vault-muted mb-2">{{ __('Remove expense') }}</div>
                <div class="font-display text-vault-text" style="font-size: 22px; font-weight: 300; line-height: 1.2;">{{ __('Remove this expense?') }}</div>
                <div class="text-vault-textsub mt-3" style="font-size: 13px; line-height: 1.5;">{{ __('This action cannot be undone.') }}</div>
            </div>
            <div class="flex justify-end gap-2">
                <flux:button variant="ghost" wire:click="cancelRemoveExpense">{{ __('Cancel') }}</flux:button>
                @if ($confirmingDeleteExpenseId)
                    <flux:button variant="danger" wire:click="removeExpense({{ $confirmingDeleteExpenseId }})">{{ __('Remove') }}</flux:button>
                @endif
            </div>
        </div>
    </flux:modal>
```

- Bound to `confirmingDeleteExpenseId` (open when non-null/truthy). Copy: eyebrow "Remove expense"; title "Remove this expense?"; "This action cannot be undone."; buttons ghost "Cancel" (`cancelRemoveExpense`) and danger "Remove" (`removeExpense(<id>)`, rendered only when an id is set). It does not name the merchant or amount. Opened from the trash button on either row variant. Outside the "no accounts" `@if`.

### 3.13 Delete account modal (lines 1202-1215)

```blade
    {{-- Delete Account Confirmation --}}
    <flux:modal wire:model.self="confirmingDeleteAccount" class="min-w-[22rem]">
        <div class="flex flex-col gap-5">
            <div>
                <div class="eyebrow text-vault-muted mb-2">{{ __('Delete account') }}</div>
                <div class="font-display text-vault-text" style="font-size: 22px; font-weight: 300; line-height: 1.2;">{{ __('Delete this account and all its expenses?') }}</div>
                <div class="text-vault-textsub mt-3" style="font-size: 13px; line-height: 1.5;">{{ __('This action cannot be undone.') }}</div>
            </div>
            <div class="flex justify-end gap-2">
                <flux:button variant="ghost" wire:click="cancelRemoveAccount">{{ __('Cancel') }}</flux:button>
                <flux:button variant="danger" wire:click="removeAccount">{{ __('Delete account') }}</flux:button>
            </div>
        </div>
    </flux:modal>
```

- Bound to `confirmingDeleteAccount`. Copy: eyebrow "Delete account"; title "Delete this account and all its expenses?"; "This action cannot be undone."; buttons ghost "Cancel" (`cancelRemoveAccount`) and danger "Delete account" (`removeAccount`). It does not name the account or count its expenses. Opened from the "Delete account" menu item (account tabs only). On confirm the page goes to the All tab.
- Closing the page template: `</section>` at line 1216.

---------------------------------------------------------------------------
## 4. CsvExpenseImporter (app/Services/CsvExpenseImporter.php, verbatim, full file)
---------------------------------------------------------------------------

```php
<?php

namespace App\Services;

use App\Models\Expense;
use App\Models\ExpenseAccount;
use Carbon\Carbon;

class CsvExpenseImporter
{
    /**
     * Parse a CSV file and return rows ready for import.
     *
     * @return array{parsedRows: array, matchedExpenses: array, feedback: string}
     */
    public function parse(string $filePath, int $accountId): array
    {
        $handle = fopen($filePath, 'r');

        if (! $handle) {
            return ['parsedRows' => [], 'matchedExpenses' => [], 'feedback' => __('Could not read the file.')];
        }

        $headers = fgetcsv($handle);
        if (! $headers) {
            fclose($handle);

            return ['parsedRows' => [], 'matchedExpenses' => [], 'feedback' => __('The file appears to be empty.')];
        }

        $headers = array_map(fn ($h) => strtolower(trim($h)), $headers);

        $dateCol = $this->detectColumn($headers, ['date', 'transaction date', 'posted date', 'posting date', 'post date']);
        $merchantCol = $this->detectColumn($headers, ['description', 'merchant', 'name', 'memo', 'payee', 'transaction']);
        $amountCol = $this->detectColumn($headers, ['amount', 'debit', 'total', 'charge']);
        $refCol = $this->detectColumn($headers, ['reference number', 'transaction id', 'reference', 'ref']);
        $statusCol = $this->detectColumn($headers, ['status']);

        if ($dateCol === null || $merchantCol === null || $amountCol === null) {
            fclose($handle);

            return ['parsedRows' => [], 'matchedExpenses' => [], 'feedback' => __('Could not detect Date, Description, or Amount columns in this file.')];
        }

        $requiredColCount = max($dateCol, $merchantCol, $amountCol);

        // Load existing reference numbers for this account (for re-import detection)
        $existingRefNumbers = Expense::where('expense_account_id', $accountId)
            ->whereNotNull('reference_number')
            ->pluck('reference_number')
            ->toArray();

        // Load unimported expenses as a consumable amount pool (for manual entry matching)
        $unimportedExpenses = Expense::where('expense_account_id', $accountId)
            ->where('is_imported', false)
            ->get(['id', 'amount', 'merchant', 'date']);

        $unimportedPool = [];
        foreach ($unimportedExpenses as $expense) {
            $unimportedPool[] = [
                'id' => $expense->id,
                'amount' => $expense->amount,
                'merchant' => $expense->merchant,
                'date' => $expense->date->format('Y-m-d'),
            ];
        }

        // First pass: collect all rows with raw signed amounts
        $rawRows = [];
        $hasNegativeAmounts = false;

        while (($row = fgetcsv($handle)) !== false) {
            if (count($row) <= $requiredColCount) {
                continue;
            }

            // Filter out non-cleared transactions when status column exists
            if ($statusCol !== null && isset($row[$statusCol])) {
                if (strtolower(trim($row[$statusCol])) !== 'cleared') {
                    continue;
                }
            }

            $rawAmount = (float) str_replace([',', '$', ' '], '', $row[$amountCol]);

            if ($rawAmount < 0) {
                $hasNegativeAmounts = true;
            }

            $rawRows[] = [
                'rawAmount' => $rawAmount,
                'merchant' => trim($row[$merchantCol]),
                'dateStr' => trim($row[$dateCol]),
                'bankRef' => ($refCol !== null && isset($row[$refCol])) ? trim($row[$refCol]) : null,
                'csvRow' => $row,
            ];
        }

        fclose($handle);

        // Track occurrence counts for hash-based reference numbers
        $lineOccurrences = [];

        // Second pass: filter and build parsed rows
        $rows = [];
        $matchedExpenses = [];

        foreach ($rawRows as $raw) {
            // In signed-amount CSVs, positive values are credits/income — skip them
            if ($hasNegativeAmounts && $raw['rawAmount'] > 0) {
                continue;
            }

            $amount = abs($raw['rawAmount']);

            if ($amount <= 0) {
                continue;
            }

            $amountCents = (int) round($amount * 100);

            try {
                $date = Carbon::parse($raw['dateStr'])->format('Y-m-d');
            } catch (\Exception $e) {
                continue;
            }

            // Build reference number: bank-provided or hash-generated with occurrence index
            $bankRef = $raw['bankRef'];
            if ($bankRef) {
                $referenceNumber = $bankRef;
            } else {
                $lineKey = implode('|', $raw['csvRow']);
                $lineOccurrences[$lineKey] = ($lineOccurrences[$lineKey] ?? 0) + 1;
                $referenceNumber = hash('xxh128', $lineKey.'|'.$lineOccurrences[$lineKey]);
            }

            // Step 1: Check reference number match (prevents re-importing)
            if (in_array($referenceNumber, $existingRefNumbers)) {
                continue;
            }

            // Step 2: Check amount match against unimported expenses (catches manual entries)
            $matchedIndex = null;
            foreach ($unimportedPool as $index => $unimported) {
                if ($unimported['amount'] === $amountCents) {
                    $matchedIndex = $index;

                    break;
                }
            }

            if ($matchedIndex !== null) {
                $matched = $unimportedPool[$matchedIndex];
                $matchedExpenses[] = [
                    'expense_id' => $matched['id'],
                    'expense_merchant' => $matched['merchant'],
                    'expense_date' => $matched['date'],
                    'csv_merchant' => $raw['merchant'],
                    'csv_date' => $date,
                    'amount' => $amountCents,
                    'reference_number' => $referenceNumber,
                ];
                unset($unimportedPool[$matchedIndex]);

                continue;
            }

            $category = $this->lookupMerchantCategory($raw['merchant']);

            $rows[] = [
                'date' => $date,
                'merchant' => $raw['merchant'],
                'amount' => $amountCents,
                'category' => $category,
                'reference_number' => $referenceNumber,
            ];
        }

        $feedback = '';
        if (empty($rows) && empty($matchedExpenses) && ! empty($rawRows)) {
            $feedback = __('All transactions in this file have already been imported.');
        }

        return ['parsedRows' => $rows, 'matchedExpenses' => $matchedExpenses, 'feedback' => $feedback];
    }

    /**
     * Import selected expenses and update matched manual entries.
     */
    public function import(array $selectedRows, array $parsedRows, array $selectedMatches, array $matchedExpenses, int $accountId): void
    {
        $account = ExpenseAccount::findOrFail($accountId);

        foreach ($selectedRows as $index) {
            if (! isset($parsedRows[$index])) {
                continue;
            }

            $row = $parsedRows[$index];

            Expense::create([
                'expense_account_id' => $accountId,
                'merchant' => $row['merchant'],
                'amount' => $row['amount'],
                'category' => $row['category'],
                'date' => $row['date'],
                'is_imported' => true,
                'reference_number' => $row['reference_number'],
            ]);
        }

        // Update approved matched manual entries so future re-imports detect them
        foreach ($selectedMatches as $index) {
            if (! isset($matchedExpenses[$index])) {
                continue;
            }

            $match = $matchedExpenses[$index];

            Expense::where('id', $match['expense_id'])
                ->update([
                    'is_imported' => true,
                    'reference_number' => $match['reference_number'],
                ]);
        }
    }

    private function detectColumn(array $headers, array $candidates): ?int
    {
        foreach ($candidates as $candidate) {
            $index = array_search($candidate, $headers);
            if ($index !== false) {
                return $index;
            }
        }

        return null;
    }

    private function lookupMerchantCategory(string $merchant): ?string
    {
        $expense = Expense::where('merchant', $merchant)
            ->whereNotNull('category')
            ->latest('date')
            ->first();

        return $expense?->category->value;
    }
}
```

Notes, in the order the code runs (design-doc numbering of the same rules is in `2026-12-14-expenses-csv-import-design.md`, "Parse rules"):

- Return shape of `parse`: `['parsedRows' => [...new rows], 'matchedExpenses' => [...], 'feedback' => string]`. A parsed row is `['date' => 'Y-m-d', 'merchant', 'amount' => cents int, 'category' => value|null, 'reference_number']`. A match is `['expense_id', 'expense_merchant', 'expense_date' => 'Y-m-d', 'csv_merchant', 'csv_date', 'amount' => cents, 'reference_number']`.
- Error feedback strings (verbatim): "Could not read the file." (fopen fails), "The file appears to be empty." (`fgetcsv` returns false, i.e. a zero-byte file; a file whose first line is blank gives `[null]`, which is truthy, so it falls to the next message), "Could not detect Date, Description, or Amount columns in this file.", and "All transactions in this file have already been imported.".
- Header handling: each header is `strtolower(trim())`; a UTF-8 BOM stays on the first header and breaks an exact match there. `detectColumn` walks the candidate list in order and returns the first header index found with `array_search` (non-strict). Candidate lists: date `date, transaction date, posted date, posting date, post date`; merchant `description, merchant, name, memo, payee, transaction`; amount `amount, debit, total, charge`; reference `reference number, transaction id, reference, ref`; status `status` (exact, so "Posting Status" is not a status column). Only date, merchant and amount are required.
- `requiredColCount = max(date, merchant, amount)` col indexes; a data row is skipped when `count($row) <= requiredColCount` (this skips blank lines, which `fgetcsv` returns as `[null]`, and short rows). The reference and status columns are NOT counted in that check.
- Status filter: when a status column exists AND the row has that field, any value other than `cleared` (trimmed, case-insensitive) skips the row (so Pending, Posted and blank are dropped).
- Amount: `(float) str_replace([',', '$', ' '], '', field)` (PHP's float cast reads the longest leading number, else 0). `$hasNegativeAmounts` becomes true if any row that passed the checks above has a negative amount (set during the first pass, before date or zero checks).
- Second pass, per raw row in file order: (1) if the file has negative amounts, skip rows with a positive amount (credits); (2) `amount = abs(raw)`; skip if `<= 0`; cents = `(int) round($amount * 100)`; (3) date: `Carbon::parse(dateStr)->format('Y-m-d')`, skipping the row silently on any exception (an EMPTY date string parses as "now" and does not throw, so a row with a blank date is imported with today's date; ambiguous dates read US-style month/day; unparseable text and impossible dates such as 13/02/2026 are skipped); (4) reference number: the bank value if truthy (PHP truthiness: `''` and `'0'` are falsy), else `hash('xxh128', implode('|', $csvRow) . '|' . n)` where `$csvRow` is the whole untrimmed row as `fgetcsv` produced it and `n` counts rows with the same joined key SO FAR among rows that reached this step (so rows skipped earlier do not consume an occurrence number); (5) skip if the reference number is in the account's existing reference numbers (loose `in_array`, loaded once before the loop for THIS account only; refs stored on other accounts do not count; two rows within one file carrying the same bank reference are NOT deduplicated against each other); (6) amount-match: walk `unimportedPool` (this account's `is_imported = 0` expenses, no ORDER BY, so insertion/id order) and take the FIRST entry whose `amount` equals the cents (strict `===`, both ints); date and merchant are ignored; the pool entry is consumed (`unset`) and the CSV row becomes a match, NOT a new row; (7) otherwise a new row with `category = lookupMerchantCategory(merchant)`.
- `lookupMerchantCategory`: `Expense WHERE merchant = :merchant AND category IS NOT NULL ORDER BY date DESC LIMIT 1`, across ALL accounts, exact string equality; so it can return `ignored`. A query per row. It uses only previously STORED expenses, never other rows in the same file.
- Feedback "already imported": set when there are no new rows, no matches, and `rawRows` is non-empty. `rawRows` holds rows that passed the column-count and status checks, BEFORE the credit, zero-amount and date filters. So the message also appears when every row was a credit, a zero amount, or had an unreadable date.
- `import(selectedRows, parsedRows, selectedMatches, matchedExpenses, accountId)`: `ExpenseAccount::findOrFail($accountId)` (the `$account` variable is otherwise unused); for each selected index that exists, `Expense::create` with the row's merchant, cents, category, date, `is_imported = true`, `reference_number`; then for each selected match index that exists, `UPDATE expenses SET is_imported = 1, reference_number = :ref WHERE id = :id` (nothing else changes on the hand-entered expense: merchant, date, category and amount stay as typed). No database transaction, no re-check that the reference number or the manual expense still qualifies, no ordering guarantee beyond the selected index order. Unticked matches leave the CSV row unimported and the manual expense unflagged, so the same match appears again next import. Unticked new rows are not stored and are offered again next time.
- The upload accepts `.csv`/`.txt` up to 2048 KB; the importer itself reads with `fopen`/`fgetcsv` (comma delimiter, `"` quote, `\` escape, no header normalization beyond lowercase+trim).

---------------------------------------------------------------------------
## 5. PEST TESTS (all Livewire tests against `pages::expenses.index` with `RefreshDatabase`)
---------------------------------------------------------------------------

`Livewire::test(...)->set('x', v)` mimics a client change (so `updated*` hooks run); `->call('m', ...)` calls a method; `->get('prop')` reads a property or computed; `->assertSet` checks a public property. "Account" = `ExpenseAccount::factory()->create()`; "expense" = `Expense::factory()` (defaults in §1). `createCsvFile($headers, $rows)` (ImportExpensesTest helper) writes a CSV with `fputcsv` to a temp stream and returns `UploadedFile::fake()->createWithContent('import.csv', $content)`; "import flow" below means: `set('selectedAccountId', (string) $account->id)` -> `call('openImportModal')` -> `set('csvFile', $csv)` (the upload triggers parsing).

### 5.1 ManageExpenseAccountsTest (12)

1. **empty state prompts to create first account**: no data; asserts the page shows "Get started" and "Create your first expense account".
2. **user can create first account from setup prompt**: set `firstAccountName` "Chase Checking", call `createFirstAccount`; no errors; the only account has that name.
3. **first account name is required**: name `''`; errors `firstAccountName` = `required`.
4. **creating first account switches to it**: after `createFirstAccount`, `selectedAccountId` and `newAccountId` equal the new id as strings.
5. **user can add an expense account via new tab**: call `addAccount`; no errors; the account is named "New".
6. **adding account switches to new account tab**: after `addAccount`: `selectedAccountId` = new id string, `isRenamingAccount` true, `renamingAccountName` "New".
7. **user can rename an expense account**: account "Old Name"; select its tab, `startRenamingAccount` -> `isRenamingAccount` true and name "Old Name"; set "New Name"; `renameAccount` -> no errors, `isRenamingAccount` false; stored name "New Name".
8. **account rename requires a name**: after `startRenamingAccount`, set name `''`, `renameAccount`; errors `renamingAccountName` = `required`.
9. **user can cancel renaming**: account "Original"; start renaming, set "Changed", `cancelRename`; `isRenamingAccount` false, `renamingAccountName` `''`; stored name still "Original".
10. **user can delete the selected expense account**: select the account's tab, call `removeAccount` (no confirm step in the test); no errors; `selectedAccountId` = `'all'`; the account row is gone.
11. **switching tabs cancels rename**: start renaming on an account tab, then `set('selectedAccountId', 'all')` -> `isRenamingAccount` false (the hook).
12. **deleting an expense account cascades to its expenses**: account with 3 expenses; `$account->delete()` (model-level); no expenses remain for its id.

### 5.2 ManageExpensesTest (30)

1. **expenses page is accessible**: GET `expenses.index` -> 200.
2. **user can add an expense**: set `newAccountId` (int), merchant "Trader Joe's", amount `42.50`, category fixed_costs, date `2026-02-10`; `addExpense`; no errors; stored: merchant, amount 4250, category `FixedCosts`, date `2026-02-10`, account id.
3. **expense amount is stored as cents**: amount `1500.99`, guilt_free -> stored 150099.
4. **merchant is required**: merchant `''` -> error `newMerchant` = `required`.
5. **amount is required**: amount `''` -> error `newAmount` = `required`.
6. **category is required**: category `''` -> error `newCategory` = `required`.
7. **date is required**: date `''` -> error `newDate` = `required`.
8. **account is required**: `newAccountId` `''` (selected tab is All, with no accounts) -> error `newAccountId` = `required`.
9. **user can edit an expense**: expense merchant "Old Merchant", amount 1000; `editExpense(id)`; set `editingMerchant` "New Merchant", `editingAmount` `25.00`; `updateExpense`; no errors; stored merchant "New Merchant", amount 2500 (the factory's category/date/account carry through the prefilled editing fields).
10. **user can change a categorized expense category directly**: fixed_costs expense; `changeCategory(id, 'guilt_free')`; stored `GuiltFree`.
11. **changeCategory ignores invalid category**: `changeCategory(id, 'not_a_category')`; category still `FixedCosts`.
12. **user can remove an expense**: `removeExpense(id)` (no prior confirm call); no errors; the row is gone.
13. **user can cancel editing**: `editExpense(id)` -> `editingExpenseId` = id; `cancelEdit` -> null.
14. **inputs are cleared after adding expense except account and date**: after a valid add, `newMerchant` `''`, `newAmount` `''`, `newCategory` `''`, `newAccountId` still the account id string, `newDate` still `2026-02-10`.
15. **merchant auto-categorization sets category from previous expense**: expense "Netflix" fixed_costs 5 days ago; `set('newMerchant', 'Netflix')` -> `newCategory` = `fixed_costs`.
16. **merchant auto-categorization does not set category when merchant not found**: `set('newMerchant', 'Unknown Merchant')` -> `newCategory` `''`.
17. **merchant auto-categorization does not override manually set category**: "Netflix" fixed_costs exists; set `newCategory` guilt_free first, then merchant "Netflix" -> category stays guilt_free.
18. **load more increases visible expenses**: 30 expenses; `perPage` is 25; `loadMore` -> 50.
19. **switching tabs resets per page**: `set('perPage', 50)` then `set('selectedAccountId', <id>)` -> `perPage` 25.
20. **deleting an expense account cascades to its expenses**: same as 5.1 #12 (model-level delete, 3 expenses gone).
21. **ignored expenses are excluded from monthly total**: this-month expenses 5000 fixed_costs and 3000 ignored; `get('monthlyTotal')` = 5000.
22. **ignored expenses are not counted as uncategorized**: one ignored expense; `get('uncategorizedCount')` = 0.
23. **user can add an expense with ignored category**: category `ignored` is accepted; stored `Ignored`.
24. **category tab filters expenses to that category**: guilt_free "Coffee Shop" and fixed_costs "Electric Company"; `set('selectedAccountId', 'category:guilt_free')`; page shows "Coffee Shop", not "Electric Company".
25. **monthly history shows previous months totals**: last month: 5000 fixed_costs (day 6) and 3000 guilt_free (day 11); history has 1 month, total 8000, categories fixed_costs 5000 and guilt_free 3000.
26. **monthly history excludes current month**: one expense now -> history empty.
27. **monthly history excludes ignored expenses**: last month 5000 fixed_costs and 2000 ignored; 1 month, total 5000, categories lack the `ignored` key.
28. **monthly history respects account tab filter**: last month 5000 fixed_costs in account 1 and 3000 guilt_free in account 2; with the account-1 tab selected: 1 month, total 5000.
29. **monthly history orders by most recent month first**: 1000 three months ago and 2000 last month; history has 2 months, `[0].total` 2000 then `[1].total` 1000.
30. **monthly history toggle shows and hides previous months**: one expense last month; page shows "Previous months" and does NOT show last month's `F Y`; `toggle('showMonthlyHistory')` -> page shows last month's `F Y`. (Despite its name it only tests show.)

Test-setup warning for the port: tests 21, 25-29 use `now()->subMonth()` etc. and can be flaky around month ends in the old suite (for example `subMonths(3)` and `subMonth()` from the 31st).

### 5.3 ImportExpensesTest (42)

Modal and parsing:

1. **user can open import modal from account tab**: select the account tab, `openImportModal` -> `showImportModal` true, `importAccountId` = the account id (int).
2. **import modal sets null account id when on all tab**: tab `all`, `openImportModal` -> `importAccountId` null.
3. **csv file is parsed on upload**: Date/Description/Amount rows `2026-02-01 Starbucks 5.50` and `2026-02-02 Amazon 42.99`; after upload `showImportModal` true; `parsedRows` has 2, [0] merchant "Starbucks" amount 550, [1] "Amazon" 4299.
4. **csv import detects common header names**: headers `Transaction Date, Merchant, Debit`, one row `2026-02-05 Target 15.00` -> 1 row, merchant "Target".
5. **csv import converts negative amounts to positive**: one row `-5.50` -> 1 row, amount 550.
6. **csv import filters out manual entries with matching amount**: hand entry 550 "Coffee Shop" dated 2026-01-30 (`is_imported` false); CSV `Starbucks 5.50` and `Amazon 42.99` -> `parsedRows` has 1 (Amazon); the Starbucks row is consumed as a match.
7. **csv import auto-categorizes known merchants**: stored "Netflix" fixed_costs 10 days ago; CSV `Netflix 15.99` -> `parsedRows[0].category` = `fixed_costs`.
8. **csv import defaults unknown merchants to uncategorized**: CSV "Unknown Store" -> category null.
9. **all parsed rows are selected by default**: 3 rows -> `selectedRows` = `[0, 1, 2]`.
10. **user can import selected expenses**: 3 rows; `set('selectedRows', [0, 2])`; `importExpenses` -> `showImportModal` false, `parsedRows` `[]`; 2 expenses stored in date order: Starbucks 550 and Target 1500, both on the account.
11. **import assigns expenses to the correct account**: two accounts; the second's tab; one row; `importExpenses` -> the expense belongs to account 2.
12. **user can cancel import**: open, `cancelImport` -> `showImportModal` false, `parsedRows` `[]`, `selectedRows` `[]`.
13. **csv import skips rows with zero amount**: `Refund 0.00` and `Starbucks 5.50` -> 1 row (Starbucks).
14. **csv import handles dollar signs and commas in amounts**: `$1,500.99` -> amount 150099 (the CSV writer quotes the field).
15. **csv import detects posting date header**: headers `Posting Date, Description, Amount`; `2/10/2026, Electric Bill, -105.52` -> 1 row: merchant "Electric Bill", date `2026-02-10`, amount 10552.
16. **csv import filters out credits in signed-amount format**: headers `Posted Date, Payee, Amount`; `TACO BELL -20.66`, `CASH REWARDS STATEMENT CREDIT 29.59`, `CHOCOLATE SHOP -24.00` -> 2 rows: TACO BELL 2066 then CHOCOLATE SHOP 2400.
17. **csv import keeps all positive amounts when no negatives exist**: two positive rows -> 2 rows.

Import tracking and reference numbers:

18. **imported expenses are saved with is_imported and reference_number**: one row, `importExpenses` -> the expense `is_imported` true, `reference_number` not null.
19. **manually created expenses default to not imported**: add via the form fields (tab selected, `newAccountId`, guilt_free) -> `is_imported` false, `reference_number` null.
20. **re-importing the same csv filters all rows via reference number**: import 2 rows (2 stored); a second identical file -> `parsedRows` 0 and `importFeedback` = "All transactions in this file have already been imported."
21. **bank-provided reference number is detected and stored**: extra column `Reference Number` = `REF-12345` -> stored `reference_number` is `REF-12345`.
22. **two identical csv lines get distinct hash-based reference numbers**: two identical rows imported -> 2 stored with different `reference_number`.

Amount matching:

23. **matched expenses include both manual and csv details**: hand entry `2026-01-29`, 550, "Coffee"; CSV `2026-02-01 Starbucks 5.50` -> 1 match with `expense_merchant` "Coffee", `expense_date` `2026-01-29`, `csv_merchant` "Starbucks", `csv_date` `2026-02-01`, `amount` 550.
24. **selected matches default to all indices**: hand entries 550 and 4299; CSV rows 5.50 and 42.99 -> `selectedMatches` = `[0, 1]`.
25. **approved match updates manual entry on import**: hand entry 550; CSV one row 5.50; `importExpenses` -> the hand entry now `is_imported` true with a non-null reference; total expenses still 1.
26. **deselecting a match prevents manual entry from being updated**: hand entry 550; CSV 5.50 and 42.99; `set('selectedMatches', [])`; `importExpenses` -> hand entry unchanged (not imported, null ref); the Amazon row is imported (2 expenses total).
27. **two manual entries with same amount match csv rows one-to-one**: two hand entries 550; CSV two 5.50 rows -> `parsedRows` 0, `matchedExpenses` 2.
28. **one manual entry consumes only one csv row when multiple match**: one hand entry 550; CSV two 5.50 rows -> `parsedRows` 1, `matchedExpenses` 1.
29. **matched manual entries are not updated if import is cancelled**: hand entry 550; CSV 5.50; `cancelImport` -> entry unchanged.

Status and scoping:

30. **pending transactions are filtered out when status column is present**: headers `Status, Date, Description, Amount`; Cleared Starbucks, Pending Amazon, Cleared Target -> 2 rows (Starbucks, Target).
31. **imported expense in one account does not affect dedup for another**: hand entry 550 in account 1; import into account 2 CSV 5.50 -> 1 new row, 0 matches.

Uncategorized tab, categorize and bulk categorize (these live in the import test file):

32. **uncategorized tab appears when uncategorized expenses exist**: one expense with null category; page shows "Uncategorized" and "1 expense needs categorizing".
33. **uncategorized tab hidden when no uncategorized expenses**: only a categorized expense; page shows neither "expense needs categorizing" nor "expenses need categorizing".
34. **uncategorized tab filters to only uncategorized expenses**: one fixed_costs "Categorized One", one null "Uncategorized One"; tab `uncategorized` -> `get('expenses')` has 1: "Uncategorized One".
35. **uncategorized expenses can be categorized via inline select**: null-category expense; `categorizeExpense(id, 'guilt_free')` -> stored `GuiltFree`.
36. **categorizeExpense rejects invalid category**: `categorizeExpense(id, 'InvalidCategory')` -> still null.
37. **categorizing shows bulk prompt when other uncategorized expenses exist for same merchant**: 4 null-category "Starbucks" expenses; categorize one as guilt_free -> `showBulkCategorizeModal` true, merchant "Starbucks", category `guilt_free`, count 3.
38. **categorizing does not show bulk prompt when no other uncategorized expenses exist**: single null "Starbucks" -> modal flag false.
39. **bulk categorize updates all uncategorized expenses for the merchant**: 1 + 3 null "Starbucks"; categorize one then `bulkCategorize` -> the other 3 are `GuiltFree`.
40. **bulk categorize does not overwrite already categorized expenses**: 2 null + 1 fixed_costs "Starbucks"; categorize one null as guilt_free, `bulkCategorize` -> the fixed_costs one is unchanged.
41. **cancelling bulk categorize leaves other expenses uncategorized**: two null "Starbucks"; categorize one -> modal true; `cancelBulkCategorize` -> modal false, merchant `''`, count 0; the other stays null.
42. **uncategorized tab category buttons do not have wire:confirm after switching from display mode**: described in §3.8 (the HTML check on the Uncategorized tab).

Gaps in the old suite worth knowing (none of these behaviors is tested): `updateExpense` validation, `changeCategory` side effects on missing ids, `removeAccount` guards, `loadMore`'s `hasMore`, the `perPage` cap, `monthlyTotal` for a category or uncategorized tab, `categoryTotals`, the null-category merchant crash, match/credit edge cases (blank dates, zero-length files, missing columns, the error feedback strings other than "already imported"), `confirm*` actions, and `renameAccount` on a non-account tab.

---------------------------------------------------------------------------
## 6. SURPRISES AND QUIRKS
---------------------------------------------------------------------------

Confirmed from the code (each says whether the design doc already knows it):

1. **Add form category fill crashes on a null category (confirmed; design doc knows).** `updatedNewMerchant` reads `$recentExpense->category->value` from the latest expense with that merchant even when its category is null: PHP reads a property of null, Laravel turns the warning into an exception, and the request fails (assigning null to the `string` `newCategory` would be a TypeError anyway). It also: runs on blur only; ignores the selected account (any account's expense counts); breaks date ties arbitrarily; matches the merchant case-sensitively and exactly; skips when `newMerchant` is `''` or `'0'` or a category is already chosen. The importer's equivalent, `lookupMerchantCategory`, DOES skip null categories (`whereNotNull`).
2. **Import CSV only on account tabs, so the picker is unreachable (confirmed; design doc knows).** `openImportModal` is only wired to the "Import CSV" button, which is inside `@elseif (is_numeric($selectedAccountId))`, so `importAccountId` is always set; the "Import into account" select and the `! $importAccountId` branch are dead UI. Also hidden while renaming an account. The `all` tab test (`importAccountId` null) exercises a state the UI cannot produce.
3. **This month's total drops NULL categories (confirmed; design doc knows).** `where('category', '!=', 'ignored')` is NULL in SQL for NULL categories, so uncategorized expenses are excluded from the total, from the chips (chips use `= :value`) and from each previous month's total. The same expression drives `monthlyHistory`. Consequence: on the Uncategorized tab the card always shows `$0.00`.
4. **Drag and drop is advertised but not implemented.** The drop zone says "Drag and drop or click to browse" but the markup has no drop handler and the file input is hidden (`class="hidden"`), so a drop on the label does nothing; only click-to-browse works.
5. **Account header shows no account name.** An account tab's header row has only "Import CSV" and the "..." menu; on All, Uncategorized and category tabs it is empty.
6. **Server-side tab changes skip the reset hook.** `addAccount`, `createFirstAccount` and `removeAccount` assign `selectedAccountId` in PHP, which does not fire `updatedSelectedAccountId`: `perPage` is not reset, an open inline edit is not cancelled, and (for create/delete) rename state is not cleared. After deleting an account while `perPage` was 75, the All tab still shows 75.
7. **Stale `newAccountId` after deleting an account.** `addExpense` copies the tab's account into `newAccountId` and keeps it. After that account is deleted (tab goes to All), the picker's bound value is the deleted id while the select shows no match; validation is only `required|integer` (no `exists`), so adding then inserts with a dead account id (a foreign-key error if SQLite foreign keys are on). Likely, not exercised by tests.
8. **Uncategorized rows cannot be edited.** The pencil only exists on categorized rows; an uncategorized row has category buttons and a trash button. (And `editExpense` on an uncategorized expense would fill `editingCategory` with `''`, which the edit select has no option for and `required` would reject.) Also the Ignored button appears in the five "Categorize as" buttons, so one click can ignore an expense.
9. **Hover-only controls.** The pencil and trash on categorized rows are `opacity-0` until the row is hovered; there is no `group-focus-within`, so keyboard users get invisible but focusable buttons. The uncategorized row's trash is always visible.
10. **Accessible-name mismatch.** "+ New account" has `aria-label="Add account"`, replacing its visible "New account". The tabs have no tab roles; the add form's inputs have no labels (placeholders only); the import checkboxes have no labels.
11. **Dismissing a modal with X / Escape / backdrop bypasses the cancel methods.** The modals are bound with `wire:model`, so closing them only flips their flag: the bulk modal keeps its merchant/category/count, the import modal keeps its review state until the next `openImportModal`, and the remove-expense modal's id is set to a falsy value. Opening again resets what matters, so this is mostly invisible.
12. **Bulk categorize and the uncategorized warning are global.** The bulk prompt counts and updates uncategorized expenses with the same merchant across ALL accounts, not just the visible tab; the "Uncategorized (N)" tab and the warning bar also use the global count. The bulk prompt count is computed after the single update (excludes the clicked row).
13. **Category tab quirks.** The "category tab" exists only as a transient, non-clickable label after clicking a chip; `category:ignored` can't be reached from the UI. Any other string after `category:` is accepted by the filter and yields an empty list with the "No expenses yet / Add one above" empty state. The empty-state text "Add one above to start tracking." is shown there too.
14. **"All transactions in this file have already been imported." is also shown** when every row was a credit, a zero amount or an unreadable date, because `rawRows` is counted before those filters (design doc lists the credit case as a kept quirk; it does not mention zero amounts and bad dates).
15. **No dedup within one file for identical bank references.** Existing references are loaded once from the database; two rows in the same file with the same bank reference both pass and are both imported. (Hash-based references do not collide because of the occurrence counter.)
16. **Duplicate "unselected match" behavior.** A match left unticked is neither imported as new nor flagged, so it reappears as a match on every later import of that file. *(The new app changed this and the date-blind matching: see `2026-12-23-csv-unticked-matches-design.md`.)*
17. **Import preview dates are raw `Y-m-d`**, unlike the list's `M j, Y`; the preview count line has no singular form ("1 new transactions found."), and the button reads "Import 1 expenses".
18. **Edit date/amount formats.** The inline edit prefills the amount as `0.00` with no thousands separator (e.g. `1234.50`) and sanitizes `,`/`$`/spaces on save. `(int) round($x * 100)` on a float product: use the same PHP-compatible rounding in the port.
19. **Null/blank edge cases that depend on PHP.** `$expense->merchant ?: '?'` (the avatar letter uses `'?'` for `''` and `'0'`); `empty()` treats `'0'` as empty in the merchant fill; the bank-reference check `if ($bankRef)` treats `'0'` as no reference.
20. **Month-bound comparison hazard** (see §1): date cast storage format versus `Y-m-d H:i:s` bounds; worth testing the 1st of a month in the port.
21. **`categorizeExpense` throws for a missing id but silently returns for a bad category, while `changeCategory` does the reverse order** (invalid category is checked first, so a missing id with a bad category is a silent no-op).
22. **Rename/Delete guards are partial.** `startRenamingAccount`, `confirmRemoveAccount` and `removeAccount` guard only `all`; on `uncategorized` or `category:` tabs `findOrFail` would throw. Unreachable from the UI.
23. **`addAccount` creates the account immediately** (name "New"), so clicking "+ New account" and then abandoning the rename (Escape) leaves an account named "New" behind; rename Cancel does not delete it. Accounts can have duplicate names.
24. **Row fade is optimistic.** On the Uncategorized tab the row fades out for 300 ms before the server call; if the call fails the row has already faded (and stays hidden by CSS until re-render). Elsewhere the click is immediate.

### Where the old code contradicts (or qualifies) the design doc (`2026-12-14-expenses-csv-import-design.md`)

- **"An account tab shows the account name, Import CSV, and an actions menu."** The old header does not show the account name (quirk 5). Only Import CSV and the menu.
- **"Tabs: ... category tabs."** There are no standing category tabs: only a transient, non-clickable label while viewing a category reached from a chip (quirk 13).
- **"Changing tab resets paging and closes any edit or rename."** True only for client-side tab clicks. Server-side changes (new account, first account, delete account) do not (quirk 6).
- **"Inline edit of merchant, amount, category, date and account."** Only categorized rows have an edit button; uncategorized rows cannot be edited (quirk 8). The new design may keep that or allow edit; the old app did not.
- **"Dropping a file on the zone ... as in the old app."** The old zone did not accept drops (quirk 4); only click-to-browse worked, in spite of the copy. "Drag and drop or click to browse" is the old copy, not old behavior.
- **"Unreadable date: skip the row (as the old app did)".** The old `Carbon::parse` skips unparseable text, but a BLANK date string parses as now and the row is imported with today's date (§4). It also reads many formats beyond the two the design allows (for example `Feb 1 2026`, `1 Feb 2026`, `2026/02/01`, two-digit years) and reads `10/02/2026` as October 2.
- **Dedup scoping.** The design says a reference is skipped when stored "in this account" (matches the code); it also needs the quirk that two rows in one file with the same bank reference are not deduplicated (quirk 15). Its hash occurrence counter matches the code (only rows reaching the reference step count).
- **Matching "in id order".** The old query has no `ORDER BY`; id order is SQLite's implementation behavior. The design's phrasing is a safe formalization.
- **Category guess tie-break.** The design adds an id tie-break the old query lacks (the design flags it as its own call). Also note the old guess can return `ignored`.
- **"Leaving the merchant field fills the category ... if the category is still empty. It skips uncategorized expenses."** Old: blur-triggered, and does not skip them (it crashes; quirk 1); also not account-scoped.
- **"Everything goes in one db.transaction"; "check again at import time".** Both are new behavior: the old `import()` has no transaction and no re-check (§4).
- **Feedback rule.** The design says "All transactions in this file have already been imported." shows "when nothing is left to show and some rows passed steps 2-3", matching the code, which also covers zero amounts (quirk 14); the design's added date-skipped message is new.
- **Everything else checked agrees**: nav entry has no badge; 25 per page, date desc then id desc; `category != 'ignored'` quirk and its NULL consequence; the Import-on-account-tabs-only quirk; the amounts-only matching; the parse order and header candidate lists; the `format_cents` decimals and `M j, Y` / `F Y` formats.
