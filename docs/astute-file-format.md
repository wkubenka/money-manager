# The `.astute` file format

An `.astute` file holds all of one person's Astute Money data. It is a SQLite 3 database with a fixed schema. This document is for anyone writing another program that reads or changes these files. It describes schema version 1.

The file usually lives on a network share (SMB) and may be open in Astute on more than one Mac. Read [Reading and writing the file safely](#reading-and-writing-the-file-safely) before writing to one: SQLite's own locking doesn't work reliably over SMB, and a careless write can lose data without any error.

## Quick reference

| Item | Value |
| --- | --- |
| Container | SQLite 3 database, UTF-8 text |
| File extension | `.astute` |
| `PRAGMA application_id` | `0x41535455` (decimal `1095980117`; the ASCII bytes "ASTU") |
| Schema version (`PRAGMA user_version`) | `1` |
| Journal mode | Rollback journal (SQLite's default). Never WAL. |
| Foreign keys | Declared in the schema. SQLite only enforces them on a connection that runs `PRAGMA foreign_keys = ON`. |
| Lock file | `<file name>.lock` in the same folder, JSON |
| Lock heartbeat | every 45 seconds |
| A lock is stale after | 3 minutes without a heartbeat |
| Astute lets go of its lock after | 15 minutes idle |
| Astute checks the file for changes | every 15 seconds, and when its window gets focus |

## How Astute opens a file

Astute copies the file to a local working copy, then checks it:

1. `PRAGMA quick_check` must pass and `application_id` must be `0x41535455`. Otherwise Astute says "This isn't an Astute Money file."
2. If `user_version` is higher than the newest schema version Astute knows, it refuses the file: "This file was saved by a newer version of Astute Money. Please update."
3. If `user_version` is lower, Astute upgrades the working copy one version at a time.
4. It then repairs two rules if they're broken (see [Rules the data follows](#rules-the-data-follows)).
5. If it upgraded or repaired anything and the file is open for editing, it saves the file back.

Another program should make the same two checks. Don't write to a file whose `user_version` you don't know: it may have columns or rules you would break.

## Values

- **Money** is integer cents: `150050` is $1,500.50. Money is never stored as REAL.
- **Percentages** are percent, not fractions. INTEGER percent columns hold whole numbers (`15` is 15%). The REAL columns `expected_return`, `withdrawal_rate` and `interest_rate` are percent too (`7` is 7%, `24.99` is 24.99% APR).
- **Booleans** are INTEGER `0` or `1`.
- **Dates** (`expenses.date`, `profile.date_of_birth`) are TEXT `YYYY-MM-DD`.
- **`created_at` and `updated_at`** are TEXT `YYYY-MM-DD HH:MM:SS` in UTC, SQLite's `CURRENT_TIMESTAMP` format. Astute sets `updated_at` when it changes a row. Nothing in Astute depends on either column.
- **`document_meta.last_saved_at`** is ISO 8601 in UTC with milliseconds, such as `2026-12-11T18:04:05.123Z`.
- **`id`** columns are `INTEGER PRIMARY KEY AUTOINCREMENT` (except `document_meta.id`), so an id is never reused.
- **`sort_order`** puts rows in order within their list, smallest first.
- **Text**: Astute keeps names and other text to 255 characters or fewer.
- **BLOBs** are not used. Astute reads a BLOB value as NULL.

## Tables

Every column is listed in schema order. "Null" says whether the column accepts NULL. A dash means no default.

### `profile`

One row. The person's details for the retirement and emergency fund figures.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `date_of_birth` | TEXT | yes | — | `YYYY-MM-DD`, or NULL if not entered. |
| `retirement_age` | INTEGER | yes | `65` | Age the person plans to retire at, 1 to 120. |
| `expected_return` | REAL | yes | `7` | Expected yearly investment return, percent, 0 to 30. |
| `withdrawal_rate` | REAL | yes | `4` | Yearly withdrawal rate in retirement, percent, 0 to 30. |
| `emergency_fund_months` | INTEGER | no | `6` | Months of expenses the emergency fund should cover, 3 to 24. |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `spending_plans`

Conscious spending plans. There can be up to 6.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `name` | TEXT | no | — | |
| `monthly_income` | INTEGER | no | — | Take-home pay per month, cents. At least 1. |
| `gross_monthly_income` | INTEGER | no | `0` | Pay before tax per month, cents. 0 when not entered. |
| `pre_tax_investments` | INTEGER | no | `0` | Monthly 401(k), HSA and other pre-tax contributions, cents. 0 when not entered. |
| `is_current` | INTEGER | no | `0` | 1 for the current plan. Exactly one plan is current. |
| `fixed_costs_misc_percent` | INTEGER | no | `15` | Buffer for costs not listed, as a percent of the fixed-cost items, 0 to 30. |
| `created_at` | TEXT | no | `CURRENT_TIMESTAMP` | |
| `updated_at` | TEXT | no | `CURRENT_TIMESTAMP` | |

### `spending_plan_items`

The line items of a plan, such as rent or a Roth IRA contribution. There can be up to 15 per category in a plan.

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
| `balance` | INTEGER | no | — | Cents. A debt's balance is the positive amount owed; net worth subtracts it. |
| `sort_order` | INTEGER | no | `0` | Order within the category. |
| `is_emergency_fund` | INTEGER | no | `0` | 1 for the account that holds the emergency fund. |
| `minimum_payment` | INTEGER | yes | — | Debts only: the monthly minimum payment, cents. |
| `interest_rate` | REAL | yes | — | Debts only: the APR, percent, 0 to 100. |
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
| `rich_life_vision_category_id` | INTEGER | yes | — | The group, or NULL for none. Deleting the group sets this to NULL. |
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

Individual expenses, entered by hand or imported from a bank's CSV file.

| Column | Type | Null | Default | Meaning |
| --- | --- | --- | --- | --- |
| `id` | INTEGER PRIMARY KEY | no | — | |
| `expense_account_id` | INTEGER | no | — | The account. Deleting the account deletes its expenses. |
| `merchant` | TEXT | no | — | |
| `amount` | INTEGER | no | — | Cents, 0 or more. |
| `category` | TEXT | yes | — | See [Allowed values](#allowed-values). NULL means not categorized yet. |
| `date` | TEXT | no | — | `YYYY-MM-DD`. |
| `is_imported` | INTEGER | no | `0` | 1 if the expense came from a CSV import, or was matched to an imported row. |
| `reference_number` | TEXT | yes | — | Set by CSV import: a hash of the CSV line, used to skip lines already imported into this account. NULL for expenses entered by hand. Don't change it. |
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

Saved debt payoff scenarios. Each is compared against the debts in `net_worth_accounts`.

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

SQLite only applies these on a connection that has run `PRAGMA foreign_keys = ON`. Without it, deleting a plan leaves its items behind.

## Indexes

| Index | Table | Columns |
| --- | --- | --- |
| `spending_plan_items_spending_plan_id_index` | `spending_plan_items` | `spending_plan_id` |
| `expenses_expense_account_id_index` | `expenses` | `expense_account_id` |
| `expenses_expense_account_id_reference_number_index` | `expenses` | `expense_account_id`, `reference_number` |

## Allowed values

| Column | Values |
| --- | --- |
| `spending_plan_items.category` | `fixed_costs`, `investments`, `savings` |
| `expenses.category` | `fixed_costs`, `investments`, `savings`, `guilt_free`, `ignored`, or NULL |
| `net_worth_accounts.category` | `assets`, `investments`, `savings`, `debt` |
| `debt_scenarios.strategy` | `avalanche`, `snowball` |

What they mean:

- **Spending categories.** The plan's four buckets, with the share of take-home pay each should take:
  - `fixed_costs`: Fixed Costs, 50–60%
  - `investments`: Investments, 10%
  - `savings`: Savings, 5–10%
  - `guilt_free`: Guilt-Free, 20–35%
  
  Plan items never use `guilt_free`, because Guilt-Free is whatever is left. Expenses can also be `ignored` (Ignored), which leaves them out of spending totals.
- **Account categories.** `assets` (things you own), `investments`, `savings` (cash reserves) and `debt` (what you owe).
- **Debt strategies.** `avalanche` pays the highest interest rate first and `snowball` pays the smallest balance first.

Astute doesn't check these values when it reads a file. A value that isn't listed here is likely to break the screen that shows it.

## Rules the data follows

- `profile`, `windfall_plan` and `document_meta` each have exactly one row.
- When there's at least one spending plan, exactly one has `is_current = 1`. A plan can't be deleted if it's the only one.
- At least one `net_worth_accounts` row has `is_emergency_fund = 1`.
- There are at most 6 spending plans, and at most 15 items per category in a plan.
- The four `windfall_plan` percents are whole numbers from 0 to 100 that add up to 100.
- Money amounts are 0 or more. `net_worth_accounts.balance` can hold a negative number, but Astute only creates balances of at least 1 cent.

Each time Astute opens a file, it repairs two of these, and saves the repair if the file is open for editing:

- If no plan is current, it makes the plan with the lowest `id` current. It does not fix two current plans.
- If no account has `is_emergency_fund = 1`, it adds a savings account named "Emergency Fund" with a balance of 0.

## Values Astute calculates

These figures are never stored. Another program that shows them has to calculate them the same way (see `src/lib/spending/planMath.ts`).

- **Fixed-costs buffer** = the plan's `fixed_costs` items added up × `fixed_costs_misc_percent` ÷ 100, rounded half away from zero to whole cents.
- **Fixed Costs total** = the `fixed_costs` items + the buffer.
- **Guilt-Free** = `monthly_income` − all the plan's items − the buffer. It can be negative.
- **A category's share** = its total ÷ `monthly_income`, as a percent rounded half away from zero to one decimal place.
- **Net worth** = assets + investments + savings − debt.

## Reading and writing the file safely

Astute never opens the file on the share with SQLite. It copies the file to a local working copy, works on that, and publishes a new file over the old one. Another program should do the same.

### Reading

1. Note the file's modification time and size.
2. Copy it to a local disk.
3. Check the modification time and size again. If they changed, someone saved during the copy: copy it again.
4. Open the local copy.

### Writing

1. Check the lock file (below). If another program holds a fresh lock, don't write. Tell the user the file is open elsewhere.
2. Write your own lock, and keep its heartbeat fresh while you work.
3. Copy the file to a local disk as in [Reading](#reading), and keep its modification time and size.
4. Open the local copy, run `PRAGMA foreign_keys = ON`, and make your changes.
5. Update `document_meta`: add 1 to `save_counter`, and set `last_saved_by` to the computer's name and `last_saved_at` to the current time.
6. Make a single-file snapshot with `VACUUM INTO '<local temp file>'`.
7. Check the file on the share again. If its modification time or size changed since step 3, someone else saved meanwhile: don't overwrite it.
8. Copy the snapshot into the same folder as the file under a temporary name, flush it to disk (fsync), then rename it over the file. A rename within one share replaces the file in one step, so a reader never sees half a file.
9. Delete your lock when you're done.

Don't switch the database to WAL mode, and never publish a file with a `-wal` or `-journal` file beside it. WAL mode is stored in the file itself, and Astute copies only the `.astute` file, so anything left in those side files is lost.

Astute names its temporary files `.<file name>.tmp-<instance id>`. When it opens a file, it deletes files in the folder that start with `.<file name>.tmp-` and are more than 5 minutes old. Use a different name for yours.

### The lock file

While Astute has a file open for editing, it keeps a lock file in the same folder, named after the file with `.lock` added: `My Money.astute.lock`. It holds JSON like this:

```json
{ "computer": "MacBook Pro", "instanceId": "1b4e28ba-2fa1-4d2b-8c3a-6f1d1a2b3c4d", "heartbeatAt": 1796000000123 }
```

- `computer` is the computer's name. Astute shows it to the user, as in "My Money.astute is open on MacBook Pro".
- `instanceId` identifies one running copy of the program. Astute uses a random UUID each time it starts.
- `heartbeatAt` is the time of the last heartbeat, in milliseconds since 1 January 1970 UTC.

The rules:

- Rewrite the lock with a new `heartbeatAt` every 45 seconds while you hold it.
- A lock is fresh if its `heartbeatAt` is less than 3 minutes old. Treat an older lock as left behind by a crash: ignore it and replace it.
- Write the lock to a temporary file and rename it into place, as Astute does, so a reader never sees half of it.
- A lock that isn't valid JSON with these three fields counts as no lock, and Astute will replace it.
- Astute ignores a fresh lock that names its own computer, taking it for its own lock from before a restart. So a lock doesn't stop Astute from opening the file on the same Mac.

### What Astute does when the file changes

- **No lock doesn't mean Astute is closed.** After 15 minutes idle, Astute saves, deletes its lock and stops the heartbeat. When the person next uses it, it checks the file again and takes the lock back.
- **It watches the file.** Every 15 seconds, and when its window gets focus, Astute compares the file's modification time and size with what it last loaded or saved. If the file changed and Astute has no unsaved changes, it loads the new version and shows "Loaded changes from" the computer named in `last_saved_by`.
- **It never overwrites someone else's save.** If the file changed while Astute had unsaved changes, Astute stops saving and asks the person which version to keep. The other version is kept beside the file as `<name> (conflict from <computer> <YYYY-MM-DD> <HHMM>).astute`.

So a program that ignores the lock won't usually destroy data, but it can leave the person choosing between two versions of their file.

## Creating a new file

The simplest way to get a correct new file is to make one in Astute (File > New…).

To make one yourself:

1. Create an empty SQLite database.
2. Run the schema version 1 statements from `MIGRATIONS` in `src/lib/document/schema.ts`. They create the tables and the single rows in `profile`, `windfall_plan` and `document_meta`.
3. Run `PRAGMA user_version = 1` and `PRAGMA application_id = 1095980117`.
4. Add the emergency fund account:

   ```sql
   INSERT INTO net_worth_accounts (category, name, balance, sort_order, is_emergency_fund)
   VALUES ('savings', 'Emergency Fund', 0, 0, 1);
   ```

## Versions and compatibility

- `user_version` is the schema version. Each new version is one more step in `MIGRATIONS` in `src/lib/document/schema.ts`. Astute applies the missing steps in order when it opens an older file.
- Astute refuses a file with a higher `user_version` than it knows. Another program should refuse too, or at least never write to such a file.
- There's no compatibility promise between versions yet. A new version may add, rename or remove columns. Each version's changes are listed in [Version history](#version-history).
- Tables you add are kept when Astute saves, because `VACUUM INTO` copies the whole database. But Astute reserves no table names, so prefix yours with your program's name to make a clash with a future Astute table unlikely. Don't add columns to Astute's tables.

## Version history

| Version | Changes |
| --- | --- |
| 1 | First version. |

## Keeping this document current

`src/lib/document/fileFormat.test.ts` checks this document against the code: the tables, columns, relationships, indexes, allowed values, the numbers in the quick reference, and the version history. A schema change makes it fail until this document matches. The meanings, rules and file protocol are not checked, so update them by hand when they change.
