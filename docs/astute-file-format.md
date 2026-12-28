# The `.astute` file format

An `.astute` file holds all of one person's Astute Money data. It is a SQLite 3 database with a fixed schema. This document is for anyone writing another program that reads or changes these files. It describes the schema version given in the [Quick reference](#quick-reference).

The file usually lives on a network share (SMB) and may be open in Astute on more than one Mac. Read [Reading and writing the file safely](#reading-and-writing-the-file-safely) before writing to one: SQLite's own locking doesn't work reliably over SMB, and a careless write can lose data without any error.

## Quick reference

| Item | Value |
| --- | --- |
| Container | SQLite 3 database, UTF-8 text |
| File extension | `.astute` |
| `PRAGMA application_id` | `0x41535455` (decimal `1095980117`; the ASCII bytes "ASTU") |
| Schema version (`PRAGMA user_version`) | `2` |
| Journal mode | Rollback journal (SQLite's default). Never WAL. |
| Foreign keys | Declared in the schema. SQLite only enforces them on a connection that runs `PRAGMA foreign_keys = ON`. |
| Lock file | `<file name>.lock` in the same folder, JSON |
| Lock heartbeat | every 45 seconds |
| A lock is stale after | 3 minutes without a heartbeat |
| Astute lets go of its lock after | 15 minutes idle |
| Astute checks the file for changes | every 15 seconds, and when its window gets focus |
| Astute deletes its leftover temp files after | 5 minutes |
| Spending plans | at most `6` |
| Items per category in a plan | at most `15` |
| Saved debt scenarios | at most 4 (the old app showed them with an unsaved "Current Plan" scenario, 5 in all) |

## How Astute opens a file

Astute copies the file to a local working copy, then checks it:

1. `PRAGMA quick_check` must pass and `application_id` must be `0x41535455`. Otherwise Astute says "This isn't an Astute Money file."
2. If `user_version` is higher than the newest schema version Astute knows, it refuses the file: "This file was saved by a newer version of Astute Money. Please update."
3. If `user_version` is lower, Astute upgrades the working copy one version at a time.
4. It then repairs two rules if they're broken (see [Rules the data follows](#rules-the-data-follows)).
5. If it upgraded or repaired anything and the file is open for editing, it saves the file back.

Once a file is open for editing, Astute also adds an expense for every [recurring expense](#recurring_expenses) due by today, and saves the file if there were any. It does the same the first time someone uses the app on a new day.

Another program should make the same three checks. Don't write to a file whose `user_version` you don't know: it may have columns or rules you would break.

## Values

- **Money** is integer cents: `150050` is $1,500.50. Money is never stored as REAL.
- **Percentages** are percent, not fractions. INTEGER percent columns hold whole numbers (`15` is 15%). The REAL columns `expected_return`, `withdrawal_rate` and `interest_rate` are percent too (`7` is 7%, `24.99` is 24.99% APR).
- **Booleans** are INTEGER `0` or `1`.
- **Dates** (`expenses.date`, `profile.date_of_birth`) are TEXT `YYYY-MM-DD`. Write real calendar dates. Astute treats a birthday that isn't one, such as `1990-02-30`, as not entered, and shows such an expense date as stored.
- **`created_at` and `updated_at`** are TEXT `YYYY-MM-DD HH:MM:SS` in UTC, SQLite's `CURRENT_TIMESTAMP` format. Astute sets `updated_at` when it changes a row. Nothing in Astute depends on either column.
- **`document_meta.last_saved_at`** is ISO 8601 in UTC with milliseconds, such as `2026-12-11T18:04:05.123Z`.
- **`id`** columns are `INTEGER PRIMARY KEY AUTOINCREMENT` (except `document_meta.id`), so an id is never reused.
- **`sort_order`** puts rows in order within their list, smallest first. Ties are broken by `id` for plan items and by `name` for net worth accounts.
- **Text**: Astute's forms keep names and other text to 255 characters or fewer.
- **BLOBs** are not used. Astute reads a BLOB value as NULL.

## Tables

Every column is listed in schema order. "Null" says whether the column accepts NULL. A dash means no default. The exact SQL is in [Creating a new file](#creating-a-new-file).

Ranges in the Meaning column are what Astute's forms accept. A file can hold values outside them, for example after importing a backup from the old app, so a program that reads the file should cope with any value the column's type allows.

### `profile`

One row. The person's details for the retirement and emergency fund figures.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `date_of_birth` | TEXT | yes | — | `YYYY-MM-DD`. NULL when not entered. Forms accept 1900-01-01 to yesterday. |
| `retirement_age` | INTEGER | yes | `65` | Age the person plans to retire at. NULL when not entered. Forms accept 1 to 120. |
| `expected_return` | REAL | yes | `7` | Expected yearly investment return, percent. NULL when not entered. Forms accept 0 to 30. |
| `withdrawal_rate` | REAL | yes | `4` | Yearly withdrawal rate in retirement, percent. NULL when not entered. Forms accept 0 to 30. |
| `emergency_fund_months` | INTEGER | no | `6` | Months of expenses the emergency fund should cover. Forms accept 3 to 24. |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `spending_plans`

Conscious spending plans.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `name` | TEXT | no | — | |
| `monthly_income` | INTEGER | no | — | Take-home pay per month, cents. Forms require at least 1. |
| `gross_monthly_income` | INTEGER | no | `0` | Pay before tax per month, cents. 0 when not entered. |
| `pre_tax_investments` | INTEGER | no | `0` | Monthly 401(k), HSA and other pre-tax contributions, cents. 0 when not entered. |
| `is_current` | INTEGER | no | `0` | 1 for the current plan. Exactly one plan is current. |
| `fixed_costs_misc_percent` | INTEGER | no | `15` | Buffer for costs not listed, as a percent of the fixed-cost items. Forms accept 0 to 30. |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `spending_plan_items`

The line items of a plan, such as rent or a Roth IRA contribution.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `spending_plan_id` | INTEGER | no | — | The plan. Deleting the plan deletes its items. |
| `category` | TEXT | no | — | See [Allowed values](#allowed-values). |
| `name` | TEXT | no | — | |
| `amount` | INTEGER | no | — | Monthly amount, cents, 0 or more. |
| `sort_order` | INTEGER | no | `0` | Order within the plan's category. |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `net_worth_accounts`

Accounts for the net worth tracker, and the debts that debt payoff works from.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `category` | TEXT | no | — | See [Allowed values](#allowed-values). |
| `name` | TEXT | no | — | |
| `balance` | INTEGER | no | — | Cents. A debt's balance is the positive amount owed; net worth subtracts it. Forms require at least 1 cent, but the Emergency Fund account starts at 0 and an imported backup can hold any whole number, including a negative one. |
| `sort_order` | INTEGER | no | `0` | Order within the category. |
| `is_emergency_fund` | INTEGER | no | `0` | 1 for the account that holds the emergency fund. |
| `minimum_payment` | INTEGER | yes | — | Debts only: the monthly minimum payment, cents. |
| `interest_rate` | REAL | yes | — | Debts only: the APR, percent. Forms accept 0 to 100. |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `rich_life_vision_categories`

Groups for Rich Life Vision entries.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `name` | TEXT | no | — | |
| `sort_order` | INTEGER | no | `0` | |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `rich_life_visions`

Rich Life Vision entries: what a rich life means to the person.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `rich_life_vision_category_id` | INTEGER | yes | — | The group, or NULL for none. Deleting the group sets this to NULL. Astute treats an id with no matching group as none. |
| `text` | TEXT | no | — | |
| `sort_order` | INTEGER | no | `0` | |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `expense_accounts`

Accounts that expenses are recorded against, such as a credit card.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `name` | TEXT | no | — | |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `expenses`

Individual expenses, entered by hand or imported from a bank's CSV file. A program that adds expenses from its own import should set `is_imported = 1` and a `reference_number`. Otherwise Astute's next CSV import treats them as hand-entered and may offer to match them to lines in the CSV.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `expense_account_id` | INTEGER | no | — | The account. Deleting the account deletes its expenses. |
| `merchant` | TEXT | no | — | |
| `amount` | INTEGER | no | — | Cents, 0 or more. |
| `category` | TEXT | yes | — | See [Allowed values](#allowed-values). NULL means not categorized yet. |
| `date` | TEXT | no | — | `YYYY-MM-DD`. |
| `is_imported` | INTEGER | no | `0` | 1 if the expense came from a CSV import, or was entered by hand and later matched to a CSV line. Astute's CSV import may match expenses with 0 to CSV lines with the same amount, dated at most 7 days apart. |
| `reference_number` | TEXT | yes | — | Lets CSV import skip lines already imported into this account: the bank's own reference or transaction id when the CSV has one, otherwise a hash of the CSV line. A hand-entered expense matched to a CSV line gets that line's value. NULL for other hand-entered expenses. Don't change it. |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `recurring_expenses`

Expenses that come around every month, such as rent. Each one belongs to an account. On its day, Astute adds an ordinary row to `expenses` with the same account, merchant, amount and category, `is_imported = 0` and no `reference_number`. Nothing links that row back to this table.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `expense_account_id` | INTEGER | no | — | The account. Deleting the account deletes its recurring expenses. |
| `merchant` | TEXT | no | — | |
| `amount` | INTEGER | no | — | Cents. Forms require at least 1. |
| `category` | TEXT | no | — | See [Allowed values](#allowed-values). |
| `day_of_month` | INTEGER | no | — | 1 to 31, checked by the schema. In a month without that day, it's due on the month's last day. |
| `next_due_month` | TEXT | no | — | `YYYY-MM`. The next month to add. |
| `last_added_month` | TEXT | yes | — | `YYYY-MM`. The last month added. NULL if none has been. |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `windfall_plan`

One row. How to split unexpected money, such as a bonus.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `savings_percent` | INTEGER | no | `30` | |
| `investments_percent` | INTEGER | no | `50` | |
| `guilt_free_percent` | INTEGER | no | `10` | |
| `debt_percent` | INTEGER | no | `10` | |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `debt_scenarios`

Saved debt payoff scenarios, each compared against the debts in `net_worth_accounts`. The old app also showed a "Current Plan" scenario that isn't stored. Astute keeps these rows, and imports them from a backup, but doesn't show or change them yet: its Debt Payoff page isn't built.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `name` | TEXT | no | — | |
| `strategy` | TEXT | no | `'avalanche'` | See [Allowed values](#allowed-values). |
| `extra_payment_cents` | INTEGER | no | `0` | Paid each month on top of the usual debt payment, cents. The usual payment is the current plan's fixed-cost item named "Debt Payments", or the debts' minimum payments added up if there's no such item. |
| `lump_sum_cents` | INTEGER | no | `0` | A one-time extra payment, cents. 0 for none. |
| `lump_sum_month` | INTEGER | no | `1` | The month the lump sum is paid, counting the first month of the payoff as 1. |
| `sort_order` | INTEGER | no | `0` | |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `document_meta`

One row, whose `id` is always 1 (a CHECK constraint enforces it). Astute updates it every time it saves the file.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | Always 1. |
| `save_counter` | INTEGER | no | `0` | Goes up by one on every save. |
| `last_saved_by` | TEXT | yes | — | The name of the computer that saved last. NULL before the first save. |
| `last_saved_at` | TEXT | yes | — | When the file was last saved, ISO 8601 in UTC. NULL before the first save. |

## Relationships

| Column | References | On delete |
| --- | --- | --- |
| `spending_plan_items.spending_plan_id` | `spending_plans.id` | CASCADE |
| `rich_life_visions.rich_life_vision_category_id` | `rich_life_vision_categories.id` | SET NULL |
| `expenses.expense_account_id` | `expense_accounts.id` | CASCADE |
| `recurring_expenses.expense_account_id` | `expense_accounts.id` | CASCADE |

SQLite only applies these on a connection that has run `PRAGMA foreign_keys = ON`. Without it, deleting a plan leaves its items behind.

## Indexes

| Index | Table | Columns |
| --- | --- | --- |
| `spending_plan_items_spending_plan_id_index` | `spending_plan_items` | `spending_plan_id` |
| `expenses_expense_account_id_index` | `expenses` | `expense_account_id` |
| `expenses_expense_account_id_reference_number_index` | `expenses` | `expense_account_id`, `reference_number` |
| `recurring_expenses_expense_account_id_index` | `recurring_expenses` | `expense_account_id` |

## Allowed values

| Column | Values |
| --- | --- |
| `spending_plan_items.category` | `fixed_costs`, `investments`, `savings` |
| `expenses.category` | `fixed_costs`, `investments`, `savings`, `guilt_free`, `ignored`, or NULL |
| `recurring_expenses.category` | `fixed_costs`, `investments`, `savings`, `guilt_free`, `ignored` |
| `net_worth_accounts.category` | `assets`, `investments`, `savings`, `debt` |
| `debt_scenarios.strategy` | `avalanche`, `snowball` |

What they mean:

- **Spending categories.** The plan's four buckets, with the share of take-home pay each should take:
  - `fixed_costs`: Fixed Costs, 50–60%
  - `investments`: Investments, 10%
  - `savings`: Savings, 5–10%
  - `guilt_free`: Guilt-Free, 20–35%

  Astute only creates plan items in the first three, because Guilt-Free is whatever is left. A file filled from an old-app backup can also hold `guilt_free` or `ignored` plan items; Astute counts them as planned spending, which lowers Guilt-Free. Expenses and recurring expenses can also be `ignored` (Ignored), which leaves them out of spending totals.
- **Account categories.** `assets` (things you own), `investments`, `savings` (cash reserves) and `debt` (what you owe).
- **Debt strategies.** `avalanche` pays the highest interest rate first and `snowball` pays the smallest balance first.

Astute doesn't check these values when it reads a file. A value that isn't listed here is likely to break the screen that shows it.

## Rules the data follows

- `profile`, `windfall_plan` and `document_meta` each have exactly one row.
- When there's at least one spending plan, exactly one has `is_current = 1`. Astute won't delete the only plan.
- At least one `net_worth_accounts` row has `is_emergency_fund = 1`.
- The four `windfall_plan` percents are whole numbers from 0 to 100 that add up to 100.
- A recurring expense's `next_due_month` is always after its `last_added_month`. Every month before `next_due_month` is settled: its expense was added, or there was none to add. So deleting an added expense doesn't bring it back. A program that adds a due expense itself must insert the expense and move both months in one transaction, or Astute will add it again.
- A program that adds a recurring expense, or changes its `day_of_month`, must also set `next_due_month`: the first month whose due date is today or later and that comes after `last_added_month`. Otherwise Astute may add an expense dated in the past. A `next_due_month` that isn't a real `YYYY-MM` is never added.
- There are no more spending plans, plan items or saved debt scenarios than the limits in the [Quick reference](#quick-reference).

Each time Astute opens a file, it repairs two of these, and saves the repair if the file is open for editing:

- If no plan is current, it makes the plan with the lowest `id` current. It does not fix two current plans.
- If no account has `is_emergency_fund = 1`, it adds a savings account named "Emergency Fund" with a balance of 0.

## Values Astute calculates

These figures are never stored. Another program that shows them has to calculate them the same way (see `src/lib/spending/planMath.ts`, `src/lib/netWorth/netWorthMath.ts`, `src/lib/profile/retirement.ts`, `src/lib/dashboard/dashboardView.ts` and `src/lib/debt/payoff.ts`).

- **Fixed-costs buffer** = the plan's `fixed_costs` items added up × `fixed_costs_misc_percent` ÷ 100, rounded half away from zero to whole cents.
- **Fixed Costs total** = the `fixed_costs` items + the buffer.
- **Guilt-Free** = `monthly_income` − all the plan's items − the buffer. It can be negative.
- **A category's share** = its total ÷ `monthly_income`, as a percent rounded half away from zero to one decimal place. It is 0 when `monthly_income` is 0.
- **Net worth** = assets + investments + savings − debt.
- **Emergency fund runway** = the emergency fund account's balance ÷ the current plan's Fixed Costs total (buffer included), in months to one decimal place. There is none when Fixed Costs is 0 or less. The Dashboard shows it in red below half of `emergency_fund_months`.
- **Age** is whole years from `date_of_birth` to today; a birthday today counts.
- **Retirement projection.** There is none without a birthday or retirement age, or when `retirement_age` is at or below the age. The monthly rate is (1 + `expected_return` ÷ 100)^(1/12) − 1. Over (`retirement_age` − age) × 12 months, the Investments accounts' balance grows at that rate while the current plan's Investments total plus its `pre_tax_investments` is added each month. The result is rounded half away from zero to whole cents. At a rate of 0 it is the balance plus all the contributions.
- **Safe monthly withdrawal** = the projection × `withdrawal_rate` ÷ 100 ÷ 12, rounded half away from zero to whole cents. It is 0 when the rate is 0.

## Reading and writing the file safely

Astute never opens the file on the share with SQLite. It copies the file to a local working copy, works on that, and publishes a new file over the old one. Another program should do the same. The timings below are in the [Quick reference](#quick-reference).

### Reading

1. Note the file's modification time and size.
2. Copy it to a local disk.
3. Check the modification time and size again. If they changed, someone saved during the copy: copy it again.
4. Open the local copy.

Reading doesn't need a lock.

### Writing

1. Read the lock file (below). If another program holds a fresh lock, don't write. Tell the user the file is open elsewhere.
2. Write your own lock, then read it back. If it isn't yours, another program took the lock at the same moment: stop.
3. Keep the lock fresh. At each lock heartbeat, read the lock first. If a different `instanceId` holds a fresh lock, someone took the file over (Astute's "Open anyway" button does this): stop writing and don't publish anything.
4. Copy the file to a local disk as in [Reading](#reading), and keep its modification time and size.
5. Open the local copy, run `PRAGMA foreign_keys = ON`, and make your changes.
6. Update `document_meta`: add 1 to `save_counter`, and set `last_saved_by` to your computer's name and `last_saved_at` to the current time.
7. Make a single-file snapshot with `VACUUM INTO '<local temp file>'`.
8. Copy the snapshot into the same folder as the file under a temporary name, and flush it to disk (fsync).
9. Right before publishing, check two things. The lock must still be yours. The file's modification time and size must match what you kept in step 4; if they changed, someone else saved meanwhile. If either check fails, delete your temporary file and don't publish.
10. Rename the temporary file over the file. A rename within one share replaces the file in one step, so a reader never sees half a file. Keep the new modification time and size for your next save.
11. When you're done, delete the lock, but only if its `instanceId` is still yours.

The checks in step 9 and the rename in step 10 can't happen as one step over SMB. The lock is what really keeps two writers apart.

Don't switch the database to WAL mode, and never publish a file with a `-wal` or `-journal` file beside it. WAL mode is stored in the file itself, and Astute copies only the `.astute` file, so anything left in those side files is lost.

Astute names its temporary files `.<file name>.tmp-<instance id>`. When it opens a file, it deletes files in the folder whose names start with `.<file name>.tmp-` and that are older than the temp-file age in the quick reference. Use a different name for yours.

### The lock file

While Astute has a file open for editing, it keeps a lock file in the same folder, named after the file with `.lock` added: `My Money.astute.lock`. It holds JSON like this:

```json
{ "computer": "MacBook Pro", "instanceId": "1b4e28ba-2fa1-4d2b-8c3a-6f1d1a2b3c4d", "heartbeatAt": 1796000000123 }
```

- `computer` is the computer's name, which Astute shows to the user: "My Money.astute is open on MacBook Pro". Astute uses the Mac's Computer Name from Sharing settings (`scutil --get ComputerName`), or the `hostname` if that's empty.
- `instanceId` identifies one running copy of a program. Astute uses a random UUID each time it starts.
- `heartbeatAt` is the time of the last heartbeat, in milliseconds since 1 January 1970 UTC.

The rules:

- Rewrite the lock with a new `heartbeatAt` once per lock heartbeat while you hold it.
- A lock is fresh until it's older than the stale time; treat an older lock as left behind by a crash and replace it. A `heartbeatAt` in the future counts as fresh.
- `heartbeatAt` is compared with the reader's own clock, so the computers' clocks need to agree. Leave them set automatically.
- Write the lock to a temporary file and rename it into place, as Astute does, so a reader never sees half of it.
- A lock that isn't valid JSON with these three fields counts as no lock, and Astute will replace it.
- Tell locks apart by `instanceId`, not by `computer`.

Astute makes one exception you shouldn't copy. When it opens a file, comes back after being idle, or resolves a conflict, it ignores a fresh lock that names its own computer, taking it for its own lock from before a restart. So a program running on the same Mac as Astute should put a different `computer` value in its lock, such as `MacBook Pro (Other App)`. Once Astute has the file open, its heartbeat gives way to any other fresh lock, whatever computer it names.

### What Astute does when the file or lock changes

- **No lock doesn't mean Astute is closed.** After it has been idle for a while, Astute saves, deletes its lock and stops the heartbeat. When the person next uses it, it checks the file again and takes the lock back.
- **It watches the file.** On a timer, and when its window gets focus, Astute compares the file's modification time and size with what it last loaded or saved. If the file changed and Astute has no unsaved changes, it loads the new version and shows "Loaded changes from" the computer named in `last_saved_by`.
- **It gives way to a newer lock.** If another program writes a fresh lock over Astute's, Astute notices at its next heartbeat. It saves anything it hasn't saved yet (unless the file changed meanwhile, which is a conflict) and then shows the file read-only.
- **It never overwrites someone else's save.** If the file changed while Astute had unsaved changes, Astute stops saving and asks the person which version to keep. The version that isn't chosen is kept beside the file as `<name> (conflict from <computer> <date> <time>).astute`, where `<name>` is the file name without `.astute`, the date and time are local (`YYYY-MM-DD` and `HHMM`), and `/` or `:` in the computer name become `-`. If that name is taken, Astute adds ` 2`, ` 3` and so on before `.astute`.

So a program that ignores the lock won't usually destroy data, but it can leave the person choosing between two versions of their file.

## Creating a new file

The simplest way to get a correct new file is to make one in Astute (File > New…).

To make one yourself, run this script on a new, empty SQLite database on a local disk. It creates the tables and indexes, adds the rows every file starts with, and sets the file's identity.

```sql
CREATE TABLE profile (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date_of_birth TEXT,
  retirement_age INTEGER DEFAULT 65,
  expected_return REAL DEFAULT 7,
  withdrawal_rate REAL DEFAULT 4,
  emergency_fund_months INTEGER NOT NULL DEFAULT 6,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE spending_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  monthly_income INTEGER NOT NULL,
  gross_monthly_income INTEGER NOT NULL DEFAULT 0,
  pre_tax_investments INTEGER NOT NULL DEFAULT 0,
  is_current INTEGER NOT NULL DEFAULT 0,
  fixed_costs_misc_percent INTEGER NOT NULL DEFAULT 15,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE spending_plan_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  spending_plan_id INTEGER NOT NULL REFERENCES spending_plans(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  amount INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX spending_plan_items_spending_plan_id_index ON spending_plan_items(spending_plan_id);

CREATE TABLE net_worth_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  balance INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_emergency_fund INTEGER NOT NULL DEFAULT 0,
  minimum_payment INTEGER,
  interest_rate REAL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE rich_life_vision_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE rich_life_visions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rich_life_vision_category_id INTEGER REFERENCES rich_life_vision_categories(id) ON DELETE SET NULL,
  text TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE expense_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_account_id INTEGER NOT NULL REFERENCES expense_accounts(id) ON DELETE CASCADE,
  merchant TEXT NOT NULL,
  amount INTEGER NOT NULL,
  category TEXT,
  date TEXT NOT NULL,
  is_imported INTEGER NOT NULL DEFAULT 0,
  reference_number TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX expenses_expense_account_id_index ON expenses(expense_account_id);

CREATE INDEX expenses_expense_account_id_reference_number_index ON expenses(expense_account_id, reference_number);

CREATE TABLE recurring_expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_account_id INTEGER NOT NULL REFERENCES expense_accounts(id) ON DELETE CASCADE,
  merchant TEXT NOT NULL,
  amount INTEGER NOT NULL,
  category TEXT NOT NULL,
  day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
  next_due_month TEXT NOT NULL,
  last_added_month TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX recurring_expenses_expense_account_id_index ON recurring_expenses(expense_account_id);

CREATE TABLE windfall_plan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  savings_percent INTEGER NOT NULL DEFAULT 30,
  investments_percent INTEGER NOT NULL DEFAULT 50,
  guilt_free_percent INTEGER NOT NULL DEFAULT 10,
  debt_percent INTEGER NOT NULL DEFAULT 10,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE debt_scenarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  strategy TEXT NOT NULL DEFAULT 'avalanche',
  extra_payment_cents INTEGER NOT NULL DEFAULT 0,
  lump_sum_cents INTEGER NOT NULL DEFAULT 0,
  lump_sum_month INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE document_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  save_counter INTEGER NOT NULL DEFAULT 0,
  last_saved_by TEXT,
  last_saved_at TEXT
);

INSERT INTO profile DEFAULT VALUES;
INSERT INTO windfall_plan DEFAULT VALUES;
INSERT INTO document_meta (id) VALUES (1);
INSERT INTO net_worth_accounts (category, name, balance, sort_order, is_emergency_fund)
VALUES ('savings', 'Emergency Fund', 0, 0, 1);

PRAGMA user_version = 2;
PRAGMA application_id = 1095980117;
```

Then put the file on the share the way [Writing](#writing) publishes one: copy it into the folder under a temporary name, flush it to disk, and rename it into place. Check first that no file already has that name, because the rename would replace it.

## Versions and compatibility

- `user_version` is the schema version. Each new version is one more step in `MIGRATIONS` in `src/lib/document/schema.ts`. Astute applies the missing steps in order when it opens an older file.
- Astute refuses a file with a higher `user_version` than it knows. Another program should refuse too, or at least never write to such a file.
- There's no compatibility promise between versions yet. A new version may add, rename or remove columns. Each version's changes are listed in [Version history](#version-history).
- Tables you add are kept when Astute saves, because `VACUUM INTO` copies the whole database. Astute reserves no table names, so prefix yours with your program's name to make a clash with a future Astute table unlikely.
- Don't add columns to Astute's tables, and don't add triggers, views, indexes or foreign keys that refer to them. Astute turns foreign keys on, so they would run inside Astute: a foreign key could make Astute's deletes fail, and a trigger would run on Astute's writes.

## Version history

| Version | Changes |
| --- | --- |
| 1 | First version. |
| 2 | Added the `recurring_expenses` table. |

## Keeping this document current

`src/lib/document/fileFormat.test.ts` checks this document against the code:

- The script in [Creating a new file](#creating-a-new-file) must build the same database Astute builds for a new file: the same schema SQL (tables, columns, constraints, indexes, triggers and views), the same starting rows, `user_version` and `application_id`.
- The tables, relationships, indexes and allowed values above must match the schema and the code.
- The quick reference's numbers must match the code, except the debt scenario limit, which comes from the old app until Astute has a Debt Payoff page.
- Every schema version must have a row in the version history.

The meanings, rules and file protocol are not checked, so update them by hand when they change.
