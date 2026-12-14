# Phase 3, Plan 3: Expenses + CSV import — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port the old app's Expenses page and its bank-CSV import. Every row of the author's three banks' exports must get the same reference number the old app gave it, so nothing already imported is offered again.

**Architecture:**
- The same pattern as plans 1 and 2. Every rule lives in a plain TypeScript module with Vitest tests in Node: data access through the session's pinned `Db`, totals, form checks, view text, CSV parsing, review and import.
- Svelte components only connect those modules to the screen. They read with `liveQuery` and write through the data-access functions inside `attempt()`.
- CSV rows are split by Papa Parse with pinned options. Reference numbers are `hash-wasm`'s `xxhash128`. A PHP 8.3 script holding a database-free copy of the old parser generates the goldens. Committed fixtures are invented; the author's real exports are compared only locally.

**Tech Stack:** Tauri 2, SvelteKit (Svelte 5 runes, adapter-static SPA), TypeScript, Tailwind 4 (Vault theme), Vitest, better-sqlite3 (tests), bits-ui (dialogs, dropdown menu), Papa Parse 5, hash-wasm 4.

**Spec:** `docs/superpowers/specs/2026-12-14-expenses-csv-import-design.md` (the "design"), on top of `docs/superpowers/specs/2026-12-07-local-file-rewrite-design.md`.
- **Behavior reference:** `docs/superpowers/specs/2026-12-14-expenses-parity-reference.md` (the "reference"; § numbers below point into it). It was extracted from tag `v1.5.2` (commit `1085625`, identical to `main` for these files) and quotes the PHP and Blade verbatim. Read old markup with ``git show "1085625:resources/views/pages/expenses/⚡index.blade.php"``.
- **Where the sources disagree:** for page behavior, layout and copy, the reference (the shipped code) wins over the design's summary of the page. Notably: an account tab's header shows **no account name**, only Import CSV and the `…` menu (§3.1); there are **no standing category tabs**, only a non-clickable label while a category chosen from a chip is shown (§3.5); **uncategorized rows have no edit button** (§3.8). For the import, the design wins: its "Design" section is the spec, and the deliberate differences below come from it.
- **Earlier plans:** plans 1 and 2 (`docs/superpowers/plans/2026-12-09-spending-plans.md`, `2026-12-11-net-worth-dashboard.md`) and their decisions notes in `docs/superpowers/notes/` set the patterns this plan follows.

**Scope and order.** Plan 3 of 4 for Phase 3; plan 4 is Debt Payoff. The page comes first (Tasks 1–6), so the author can try it before the import exists. The import follows (Tasks 7–11). No schema change: `expense_accounts` and `expenses` and both indexes exist in schema v1. Dates in the file are always `YYYY-MM-DD` (the backup import and every form check that), so month bounds compare plain date strings.

**Deliberate differences from the old app** (each is cheap to reverse; 1–9 are from the design):
1. Names and merchants are trimmed before saving, and validation messages are this app's own short sentences, as in plans 1 and 2.
2. Leaving the merchant field fills the category from the latest expense with that merchant **that has a category**. The old code crashed on an uncategorized one.
3. The import's drop zone accepts a dropped file. The old copy said "Drag and drop" but the old zone ignored drops. Files dropped anywhere else in the app are ignored.
4. CSV dates: only `YYYY-MM-DD` and `M/D/YYYY`, and only real calendar dates. Any other date, including a blank one, skips the row, and the review says how many rows were skipped. The old `Carbon::parse` read almost anything and read a blank date as today.
5. A file that isn't UTF-8 shows "Could not read the file."
6. A leading byte-order mark is stripped before parsing.
7. Import writes in one transaction. Just before it, rows whose reference number is now stored in the account are skipped, and so are matches whose expense is gone or no longer hand-entered.
8. Bank reference numbers are compared exactly. The old `in_array` was loose (`"0123"` equalled `"123"`).
9. Ties in "the latest expense with this merchant" are broken by `id` descending, in both the import's category guess and the add form.
10. Every tab change resets paging and closes an open edit or rename, including the changes made by creating or deleting an account. The old app skipped the reset for those.
11. The add form never submits a deleted account. Its account value is cleared when the account no longer exists, and `addExpense` refuses a missing account with "That account no longer exists."
12. Closing a modal with Escape, its X or the backdrop resets it the same way Cancel does.
13. Counts read naturally for one: "1 new transaction found.", "1 matched transaction found.", "Import 1 expense". The old text said "1 new transactions found." and "Import 1 expenses".
14. A categorized row's hover-revealed Edit and Remove buttons also appear on keyboard focus (`group-focus-within`). "+ New account" is named by its visible text; the old `aria-label="Add account"` overrode it.
15. If the re-check in item 7 skipped anything, the page says so after the import: "1 row changed on another Mac while you reviewed, so it was skipped. Import the file again to check it." / "N rows changed on another Mac while you reviewed, so they were skipped. Import the file again to check them."

## Global Constraints

- Never write "budget" in code, copy, names or comments. Always use "plan".
- **The author's bank data never enters git.** No real export, and no value taken from one: merchant, amount, card digits, member name, reference number or hash. That covers fixtures, goldens, tests, snapshots, notes, commit messages and PR text. Every fixture value is invented. Real exports are read only from the folder named by `ASTUTE_BANK_CSV_DIR`, outside the repo, and the test writes nothing.
- Money is integer cents everywhere. Display text comes from `src/lib/format/money.ts`. Float results the old app rounded go through `src/lib/format/phpMath.ts` (`phpRound`, `intRound`). Never use `Math.round`, `toFixed` or `toPrecision` on money.
- Expense categories are exactly `fixed_costs`, `investments`, `savings`, `guilt_free`, `ignored` or NULL (`SpendingCategory` in `src/lib/spending/category.ts`). Totals, chips and history iterate `SPENDING_CASES` in order: Fixed Costs, Investments, Savings, Guilt-Free. Colors and labels come from `CATEGORY[c]`.
- Features read and write only through the session's pinned database (`getSession().pinnedDb()`), never the driver.
- Read-only mode: while `canEdit(session)` is false, every add, edit, delete, categorize, rename, account and import control is disabled. Data still shows.
- Forms with an Add or Save button save only on that submit (the button, or Enter in a field). Leaving the merchant field fills the category but saves nothing.
- Each action is disabled while its own write runs, so a double click or a held Enter can't run it twice.
- Every icon-only button has an `aria-label`; `IconButton` requires `label`. Exact labels are in the reference §3.
- Use the dark Vault tokens only (`vault-*` in `src/app.css`).
- Ordering:
  - Expense accounts: `name, id` (BINARY collation).
  - Expense lists: `date DESC, id DESC`.
  - The import's pool of hand-entered expenses: `id`.
  - "The latest expense with this merchant": `date DESC, id DESC`.
- Every `UPDATE` also sets `updated_at = CURRENT_TIMESTAMP`.
- Dates are `YYYY-MM-DD` strings. Pure functions take `today` as a parameter and never read the clock. Pages get it from `localToday()`.
- Svelte components contain no rules. Every rule lives in a TS module that has tests. Components are checked by `npm run check` and the hand test in Task 12.
- Commands: `npm test`, `npm run check`, `cargo test --manifest-path src-tauri/Cargo.toml`. PHP for goldens: `/usr/local/opt/php@8.3/bin/php`.
- Commit messages end with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_019m1Wik3xg6TXjXYP93xdcY
  ```
- Never use bare `git stash`.

## Review Focus

1. **A CSV the parser wasn't written for:** a fourth bank's headers, a semicolon-delimited file, a PDF or spreadsheet renamed `.csv`, an empty file, a header-only file, a file over 2 MB. Each gets a clear message and no crash or partial review. (Task 9 `files the parser wasn't written for`, Task 11 `csvSizeError` and `refuses Latin-1 bytes`.)
2. **Amount text:** `$1,500.99`, `-105.52000`, `(12.00)`, `12.00 CR`, blank, `1e3`, and absurdly large values. Each must give PHP's float and cents exactly, and never a non-integer or unsafe-integer cents value. A row whose cents would not be a safe integer is skipped like a zero amount. (Task 7 `floatCast` and `cents` goldens, Task 8, Task 9 `absurd amounts`.)
3. **The file changes during a review:** the other Mac saves, deletes the account, deletes or imports a matched hand entry. The import writes nothing it shouldn't and says what it skipped. (Task 10 `re-checks at import time`, `refuses a deleted account`.)
4. **Month edges:** an expense on the 1st or the last day of a month counts in that month, both in this month's totals and in the history. History crosses a year end (December, then January) with the right labels. (Task 2 `month edges`.)
5. **Non-ASCII merchants:** a UTF-8 merchant (`CAFÉ`, an emoji) hashes the same as PHP, round-trips through the database, and gives the right avatar letter. (Task 7 fixture row, Task 9 golden, Task 4 `avatarLetter`.)

---

### Task 1: Expense accounts and expenses data access

**Files:**
- Create: `src/lib/expenses/expenseAccounts.ts`, `src/lib/expenses/expenses.ts`, with tests `expenseAccounts.test.ts`, `expenses.test.ts`

**Interfaces:**
- Consumes: `Db` (`src/lib/db/types.ts`), `openMigratedDb()` (`src/lib/testing/migratedDb.ts`) in tests, `SpendingCategory`, `Ymd`.
- Produces:

```ts
// expenseAccounts.ts
export interface ExpenseAccount { id: number; name: string }
export function listExpenseAccounts(db: Db): Promise<ExpenseAccount[]>;          // ORDER BY name, id
export function addExpenseAccount(db: Db, name: string): Promise<number>;         // returns the new id
export function renameExpenseAccount(db: Db, id: number, name: string): Promise<void>; // ACCOUNT_GONE if missing
export function removeExpenseAccount(db: Db, id: number): Promise<void>;          // its expenses go by ON DELETE CASCADE

// expenses.ts
export interface Expense {
  id: number; accountId: number; merchant: string; amount: number;
  category: SpendingCategory | null; date: Ymd; isImported: boolean; referenceNumber: string | null;
}
export interface NewExpense { accountId: number; merchant: string; amount: number; category: SpendingCategory; date: Ymd }
export type ExpenseChange = NewExpense;
export class ExpenseRuleError extends Error {}
export const ACCOUNT_GONE = 'That account no longer exists.';
export const EXPENSE_GONE = 'That expense no longer exists.';
export function addExpense(db: Db, e: NewExpense): Promise<number>;   // is_imported 0, reference_number NULL; ACCOUNT_GONE if the account is missing
export function updateExpense(db: Db, id: number, change: ExpenseChange): Promise<void>; // EXPENSE_GONE / ACCOUNT_GONE
export function setExpenseCategory(db: Db, id: number, category: SpendingCategory): Promise<void>; // EXPENSE_GONE
export function uncategorizedCountForMerchant(db: Db, merchant: string): Promise<number>; // all accounts
export function categorizeUncategorized(db: Db, merchant: string, category: SpendingCategory): Promise<number>; // rows changed
export function removeExpense(db: Db, id: number): Promise<void>;
export function latestCategoryForMerchant(db: Db, merchant: string): Promise<SpendingCategory | null>;
export function toExpense(row: ExpenseRow): Expense; // ExpenseRow: the snake_case columns
```

- [ ] **Step 1: Write the failing tests.** Port the data-level cases of reference §5.1 and §5.2, plus the rules above. Test names and key assertions:
  - `expenseAccounts.test.ts`: `lists accounts by name then id`; `adds, renames and removes an account`; `rename of a missing account throws ACCOUNT_GONE`; `removing an account removes its expenses` (3 expenses, then none; §5.1 #12).
  - `expenses.test.ts`:
    - `adds an expense as hand-entered`: `{ merchant: "Trader Joe's", amount: 4250, category: 'fixed_costs', date: '2026-02-10' }` stores those values with `is_imported = 0` and `reference_number` NULL (§5.2 #2, §5.3 #19).
    - `accepts the ignored category` (§5.2 #23).
    - `adding to a missing account throws ACCOUNT_GONE and writes nothing`.
    - `updates every field and updated_at` (§5.2 #9); `updating a missing expense throws EXPENSE_GONE`.
    - `sets a category` (§5.2 #10, §5.3 #35).
    - `counts and categorizes uncategorized expenses with the same merchant across accounts`: four NULL `Starbucks` in two accounts and one `fixed_costs` `Starbucks`; `categorizeUncategorized(db, 'Starbucks', 'guilt_free')` returns 4 and leaves the `fixed_costs` one alone (§5.3 #37, #39, #40).
    - `removes an expense` (§5.2 #12).
    - `latest category skips uncategorized expenses`: `Netflix` `fixed_costs` on 2026-02-01 and `Netflix` NULL on 2026-02-05 gives `fixed_costs`; an unknown merchant gives null; two on the same date give the higher id's category; the match is exact and case-sensitive (`netflix` gives null).

  Run: `npx vitest run src/lib/expenses`. Expected: FAIL (modules missing).

- [ ] **Step 2: Implement** both modules. `addExpense` inserts with `INSERT … SELECT … WHERE EXISTS (SELECT 1 FROM expense_accounts WHERE id = ?)` and throws `ACCOUNT_GONE` when no row was inserted. `updateExpense` checks the account the same way. Run the tests. Expected: PASS.

- [ ] **Step 3: Commit** with the message "Add expense and expense account data access".

---

### Task 2: Expense lists and totals

**Files:**
- Create: `src/lib/expenses/expenseList.ts` and `expenseList.test.ts`
- Modify: `src/lib/format/dates.ts` and `dates.test.ts` (add `monthYearLabel`, `expenseDateLabel`)

**Interfaces:**
- Consumes: Task 1 (`Expense`, `toExpense`), `monthBounds`, `SPENDING_CASES`.
- Produces:

```ts
export type SpendingCase = (typeof SPENDING_CASES)[number];
export type ExpenseTab =
  | { kind: 'all' } | { kind: 'account'; id: number } | { kind: 'uncategorized' } | { kind: 'category'; category: SpendingCategory };
export const PAGE_SIZE = 25;
export function listExpenses(db: Db, tab: ExpenseTab, limit: number): Promise<{ expenses: Expense[]; hasMore: boolean }>;
export function uncategorizedCount(db: Db): Promise<number>; // all accounts; ignored is not uncategorized
export interface MonthHistory { month: string; label: string; total: number; categories: Partial<Record<SpendingCase, number>> }
export interface ExpenseTotals { monthTotal: number; categoryTotals: Record<SpendingCase, number>; history: MonthHistory[] }
export function expenseTotals(db: Db, tab: ExpenseTab, today: Ymd): Promise<ExpenseTotals>;
// dates.ts
export function monthYearLabel(month: string): string;  // '2026-11' → 'November 2026' (Carbon 'F Y')
export function expenseDateLabel(date: Ymd): string;    // '2026-02-10' → 'Feb 10, 2026' (Carbon 'M j, Y'); a non-date shows as stored
```

The SQL meaning is reference §2.2, with the tab filter of `applyTabFilter`:
- uncategorized: `category IS NULL`; category: `category = ?`; account: `expense_account_id = ?`.
- `monthTotal`: this month, `category != 'ignored'`. That also drops NULL categories, a kept quirk, so the Uncategorized tab shows `$0.00`.
- `categoryTotals`: this month, `category = ?` for each spending case, 0 when none.
- `history`: dates before this month's first day, `category != 'ignored'`, grouped by `substr(date, 1, 7)`, newest month first. Per month, each spending case's total, kept only when above 0.
- `listExpenses` fetches `limit + 1` rows to set `hasMore`.

- [ ] **Step 1: Write the failing tests** (today is `2026-03-15` unless stated):
  - `lists newest first, 25 at a time`: 30 expenses; `listExpenses(db, all, 25)` gives 25 and `hasMore: true`; with 50 it gives 30 and `hasMore: false` (§5.2 #18).
  - `filters by tab`: one expense per kind; each tab kind returns only its own (§5.2 #24, §5.3 #34).
  - `uncategorized count ignores ignored` (§5.2 #22).
  - `month total excludes ignored and uncategorized`: 5000 `fixed_costs`, 3000 `ignored`, 700 NULL this month gives 5000 (§5.2 #21).
  - `category totals for this month`: 0 for cases with none.
  - `history`: §5.2 #25–#29 with fixed dates instead of `now()`. Last month (`2026-02-06` 5000 `fixed_costs`, `2026-02-11` 3000 `guilt_free`) gives one month `{ month: '2026-02', label: 'February 2026', total: 8000, categories: { fixed_costs: 5000, guilt_free: 3000 } }`. It excludes the current month and `ignored`, respects the account tab, and lists the newest month first.
  - `month edges`: `2026-03-01` and `2026-03-31` count in March's totals; `2026-02-28` lands in history, not this month. With today `2027-01-10`, December 2026 and November 2026 history entries come in that order, labeled `December 2026` and `November 2026`.
  - `dates.test.ts`: `monthYearLabel('2026-11')` is `November 2026`; `expenseDateLabel('2026-02-10')` is `Feb 10, 2026`; `expenseDateLabel('2026-02-30')` is `2026-02-30`.

  Run: `npx vitest run src/lib/expenses/expenseList.test.ts src/lib/format/dates.test.ts`. Expected: FAIL.

- [ ] **Step 2: Implement.** Run the tests. Expected: PASS.

- [ ] **Step 3: Commit** with the message "Add expense lists, month totals and history".

---

### Task 3: Expense form checks

**Files:**
- Create: `src/lib/expenses/expenseForm.ts` and `expenseForm.test.ts`

**Interfaces:**
- Consumes: Task 1 (`NewExpense`, `Expense`), Task 2 (`ExpenseTab`), `requiredAmount`, `nameError`, `Validated` (`src/lib/forms/fields.ts`), `centsToInput`, `isYmd`.
- Produces:

```ts
export interface ExpenseFields { accountId: string; date: string; merchant: string; category: string; amount: string }
export function validateExpense(f: ExpenseFields, accountIds: number[]): Validated<NewExpense, keyof ExpenseFields>;
export function addFieldsFor(tab: ExpenseTab, current: ExpenseFields, accountIds: number[], today: Ymd): ExpenseFields;
export function fieldsAfterAdd(f: ExpenseFields): ExpenseFields;
export function expenseEditFields(e: Expense): ExpenseFields;
export function shouldFillCategory(f: ExpenseFields): boolean;
```

Rules:
- `validateExpense` trims the merchant. Messages:
  - account: `Choose an account.` when blank or not in `accountIds`;
  - merchant: `Enter a merchant.`, or `TOO_LONG` over 255 characters;
  - amount: `requiredAmount` with `{ required: 'Enter an amount.', numeric: 'Enter an amount, like 42.50.', min: 'The amount must be at least $0.01.' }`;
  - category: `Choose a category.` unless one of the five values;
  - date: `Enter a date.` unless `isYmd`.
- `addFieldsFor`: on an account tab, `accountId` becomes that account. An `accountId` not in `accountIds` becomes `''` (difference 11). A blank `date` becomes `today`. Everything else is kept.
- `fieldsAfterAdd` clears merchant, category and amount, and keeps account and date (§5.2 #14).
- `expenseEditFields`: amount via `centsToInput` (`1234.50`, no thousands separator); category as stored.
- `shouldFillCategory`: the trimmed merchant isn't `''` and the category is `''` (§5.2 #15–#17).

- [ ] **Step 1: Write the failing tests**:
  - `accepts a full expense`: `{ accountId: '3', date: '2026-02-10', merchant: " Trader Joe's ", category: 'fixed_costs', amount: '$1,500.99' }` gives `{ accountId: 3, merchant: "Trader Joe's", amount: 150099, category: 'fixed_costs', date: '2026-02-10' }` (§5.2 #2–#3).
  - `requires each field`: one case per field with its message (§5.2 #4–#8).
  - `rejects an account that no longer exists`.
  - `accepts ignored`, `rejects an unknown category`.
  - `rejects an impossible date` (`2026-02-30`).
  - `addFieldsFor` cases: account tab, deleted account, blank date filled.
  - `fieldsAfterAdd keeps account and date`.
  - `edit fields`: an expense of 123450 cents gives amount `1234.50`.
  - `fills the category only when it is empty and the merchant is not`.

  Run: `npx vitest run src/lib/expenses/expenseForm.test.ts`. Expected: FAIL.

- [ ] **Step 2: Implement.** Run the tests. Expected: PASS.

- [ ] **Step 3: Commit** with the message "Add expense form checks".

---

### Task 4: Page data and view text

**Files:**
- Create: `src/lib/expenses/pageData.ts`, `src/lib/expenses/expensesView.ts`, with tests `pageData.test.ts`, `expensesView.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2, `CATEGORY`.
- Produces:

```ts
// pageData.ts
export interface ExpensesPageData {
  accounts: ExpenseAccount[]; tab: ExpenseTab; expenses: Expense[]; hasMore: boolean;
  uncategorizedCount: number; totals: ExpenseTotals;
}
export function loadExpensesPage(db: Db, tab: ExpenseTab, limit: number, today: Ymd): Promise<ExpensesPageData>;
// `tab` in the result is resolveTab(tab, accounts): the page shows that tab.

// expensesView.ts
export interface TabItem { key: string; label: string; tab: ExpenseTab | null; selected: boolean; warm: boolean }
export function tabItems(accounts: ExpenseAccount[], uncategorizedCount: number, tab: ExpenseTab): TabItem[];
export function resolveTab(tab: ExpenseTab, accounts: ExpenseAccount[]): ExpenseTab; // a missing account → all
export function sameTab(a: ExpenseTab, b: ExpenseTab): boolean;
export function needsCategorizingText(n: number): string;   // '1 expense needs categorizing' / 'N expenses need categorizing'
export function avatarLetter(merchant: string): string;      // first character uppercased; '' and '0' give '?'
export function importCountsText(matches: number, news: number): string;
export function importButtonText(selected: number): string;  // 'Import 1 expense' / 'Import N expenses'
export function unreadableDatesText(n: number): string;      // the design's two sentences
export function skippedAtImportText(n: number): string;      // difference 15's two sentences
```

- `tabItems` follows reference §3.5:
  - All, then each account by name, then `Uncategorized ({n})` only when n > 0 (`warm: true`), then the category label `CATEGORY[c].label` with `tab: null` while a category tab is shown.
  - "+ New account" is not a tab item; the component renders it after the items.
- `importCountsText`: `'{m} matched, {n} new transaction(s) found.'`, `'{m} matched transaction(s) found.'` or `'{n} new transaction(s) found.'`. The noun is singular when the number before it is 1.
- `avatarLetter` takes the first code point, so an emoji stays whole.

- [ ] **Step 1: Write the failing tests**:
  - `pageData.test.ts`: `loads the tab's list, totals, accounts and count`; `falls back to All when the account is gone`.
  - `expensesView.test.ts`:
    - `tab items in order with the Uncategorized count`;
    - `no Uncategorized tab at 0` (§5.3 #33);
    - `a category tab shows a label`;
    - the text helpers at 1 and at 2: `needsCategorizingText(1)` is `1 expense needs categorizing` (§5.3 #32), `importCountsText(1, 2)` is `1 matched, 2 new transactions found.`, `importCountsText(0, 1)` is `1 new transaction found.`, `importButtonText(1)` is `Import 1 expense`;
    - `avatarLetter`: `'starbucks'` gives `S`, `'école'` gives `É`, `'0'` and `''` give `?`, `'🍕 Pizza'` gives `🍕`.

  Run: `npx vitest run src/lib/expenses`. Expected: the new tests FAIL.

- [ ] **Step 2: Implement.** Run the tests. Expected: PASS.

- [ ] **Step 3: Commit** with the message "Add Expenses page data and view text".

---

### Task 5: Expenses page: tabs, accounts, totals and the add form

**Files:**
- Modify: `src/routes/expenses/+page.svelte` (replace the placeholder)
- Create: `src/lib/expenses/ExpenseTabs.svelte`, `AccountHeader.svelte`, `FirstAccountCard.svelte`, `MonthSummaryCard.svelte`, `AddExpenseForm.svelte`, `DeleteAccountModal.svelte`
- Modify: `src/lib/ui/Modal.svelte`. Add an optional `children?: Snippet`, rendered between the description and the actions; `size?: 'default' | 'wide'` (wide is `w-[760px]`); and `onclose?: () => void`, called when the dialog closes by Escape, X or backdrop (difference 12).

**Interfaces:**
- Consumes: Tasks 1–4; `liveQuery`, `attempt`, `canEdit`, `getSession`, `localToday`; `Modal`, `IconButton`, `Button`, `TextField`, `PageHeading`, `Icon`; bits-ui `DropdownMenu` for the `…` account menu.
- Produces: the page's state, which Tasks 6 and 11 extend:
  - `tab: ExpenseTab` and `limit: number` live in `+page.svelte`. The `liveQuery` load reads them, and the page calls `q.refresh()` after changing either.
  - `selectTab(tab)` sets the tab, resets `limit` to `PAGE_SIZE`, closes an edit or rename (difference 10), and refreshes. Every tab change, including those after creating or deleting an account, goes through it.

- [ ] **Step 1: Build** from reference §0, §2.3 and §3.1–§3.7 and §3.13, with all copy verbatim except the deliberate differences:
  - **Heading** per §0.
  - **Account header (§3.1):** only on account tabs. `Import CSV` (opens the import modal from Task 11; until then it is rendered disabled) and the `…` menu (`Account actions`) with `Rename account` and `Delete account`. Rename is inline, with Save and Cancel; Enter saves, Escape cancels. The name is checked with `nameError(name, 'Enter a name.')`. Both are hidden while renaming, as in §3.1.
  - **Get started (§3.2)** when there are no accounts: `createFirstAccount` validates the name, adds it and selects its tab.
  - **"+ New account"** adds an account named `New`, selects it, and opens rename with `New` selected (§2.3 `addAccount`).
  - **Delete account modal (§3.13):** removes the account, then `selectTab({ kind: 'all' })`.
  - **Month summary (§3.3–§3.4):** this month's total and the four category chips. Clicking a chip selects that category's tab. "Previous months" toggles the history list. It is shown only when there is history, collapsed by default, and stays open across tab changes.
  - **Uncategorized bar (§3.6):** `needsCategorizingText` and `Review`, shown when the count is above 0 and the tab isn't Uncategorized.
  - **Add form (§3.7):** fields from `addFieldsFor`; the account picker as in §3.7. On merchant `blur`, when `shouldFillCategory`, set the category from `latestCategoryForMerchant`. On submit, `validateExpense`, then `addExpense`, then `fieldsAfterAdd`, with errors under the fields.
  - Read-only disables every control here.

- [ ] **Step 2: Check.** Run: `npm test && npm run check`. Expected: all pass, 0 errors, 0 warnings.

- [ ] **Step 3: Commit** with the message "Port the Expenses page's tabs, accounts, totals and add form".

---

### Task 6: Expenses page: the list, editing, categorizing and deleting

**Files:**
- Create: `src/lib/expenses/ExpenseList.svelte`, `ExpenseRow.svelte`, `BulkCategorizeModal.svelte`, `RemoveExpenseModal.svelte`
- Modify: `src/routes/expenses/+page.svelte`

**Interfaces:**
- Consumes: Tasks 1–5 (`setExpenseCategory`, `uncategorizedCountForMerchant`, `categorizeUncategorized`, `updateExpense`, `removeExpense`, `expenseEditFields`, `validateExpense`, `avatarLetter`, `expenseDateLabel`, `formatCents`, `selectTab`).

- [ ] **Step 1: Build** from reference §3.8–§3.12 and §2.3, with copy verbatim except the deliberate differences:
  - **Categorized rows:** avatar letter in the category color (`#9aad9e` when none), merchant, `expenseDateLabel`, account name, the category control (`Change category`), and `$` + `formatCents(amount, 2)`. `Edit expense` and `Remove expense` are revealed on hover and on focus within the row (difference 14).
  - **Editing row:** merchant, amount, category, date and account, then Save and Cancel. Enter saves. It is checked with `validateExpense`; on success `updateExpense` runs and the row closes. One row edits at a time.
  - **Uncategorized rows:** five `Categorize as {label}` buttons, Ignored included, and `Remove expense`. No edit button. On the Uncategorized tab, the row fades out over 300 ms after the write succeeds (§3.8), not before it.
  - **Bulk prompt (§3.11):** after a categorize, if `uncategorizedCountForMerchant` is above 0, show "Categorize similar expenses?" with the merchant, the count and the category. `Categorize all` runs `categorizeUncategorized`; `No thanks` closes it.
  - **Remove expense modal (§3.12).**
  - **Empty states (§3.8):** `All caught up` / `No uncategorized expenses.` on the Uncategorized tab, otherwise `No expenses yet` / `Add one above to start tracking.`
  - **More (§3.9):** when `hasMore`, a `Load more` button adds `PAGE_SIZE` to `limit` and refreshes.
  - Read-only disables every control here.

- [ ] **Step 2: Check.** Run: `npm test && npm run check`. Expected: all pass, 0 errors, 0 warnings.

- [ ] **Step 3: Commit** with the message "Port the Expenses list, editing, categorizing and deleting".

---

### Task 7: CSV fixtures and goldens from PHP 8.3

**Files:**
- Create: `scripts/parity/expenses-csv.php`
- Create: `src/lib/expenses/fixtures/capital-one.csv`, `citi.csv`, `desert-financial.csv`, `edge-cases.csv` (invented data), and `src/lib/expenses/fixtures/expenses-csv.golden.json` (generated and committed)

**Interfaces:**
- Produces: `php scripts/parity/expenses-csv.php <folder>` prints this JSON. It reads every `*.csv`, `*.CSV` and `*.txt` file directly in the folder, in sorted order, and nothing else.

```ts
{
  floatCast: { in: string; out: number }[];   // (float) $in
  cents: { in: string; out: number }[];       // (int) round(abs((float) $in) * 100)
  files: Record<string /* basename */, {
    feedback: string | null;   // 'The file appears to be empty.' / 'Could not detect …' ; null otherwise
    columns: { date: number; merchant: number; amount: number; reference: number | null; status: number | null } | null;
    passedFilters: number;     // rows surviving steps 2–3 (count($rawRows))
    rows: { date: string; merchant: string; cents: number; referenceNumber: string }[]; // steps 4–9, in file order
  }>;
}
```

- [ ] **Step 1: Write the script.** It restates `CsvExpenseImporter::parse` from reference §4, steps 1–9 of the design's "Parse rules", without the database: no stored references, no matching, no category lookup. The code is verbatim: `fgetcsv`, the `detectColumn` lists, the status and short-row rules, `(float) str_replace(…)`, the negative-amounts pass, `(int) round($amount * 100)`, `Carbon::parse` as `new DateTime($s)` with `date_default_timezone_set('UTC')` (a failure skips the row), and the reference number with its occurrence counter. Header comment: the source commit `1085625` and the run command. Set `ini_set('serialize_precision', '-1')` and print with `json_encode($out, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)`.
  - `floatCast` inputs: `'', '0', '0.00', '12', '5.50', '-5.50', '1500.99', '-105.52000', '1e3', '1E-2', '.5', '-.5', '+5', '5.', '12abc', 'abc', '(12.00)', '12.00CR', '1.2.3', '--5', '0x1A', '1e', 'e5', '-', '.', 'INF', 'NAN', '9999999999999999999', '1e308', '1e309', '0.1', '0.7'`.
  - `cents` inputs: the `floatCast` inputs plus `'1.005', '2.675', '0.125', '0.005', '0.004', '1.955', '12.34000', '-0.015'`.

- [ ] **Step 2: Write the fixtures**, invented data in each bank's exact layout:
  - **`capital-one.csv`:**
    - header `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit`;
    - LF line endings, no quotes, `YYYY-MM-DD` dates, card `1234`;
    - 5 debits and 2 credits (Credit filled, Debit empty);
    - the file ends with a blank line, so its last bytes are `\n\n`.
  - **`citi.csv`:**
    - header `Status,Date,Description,Debit,Credit,Member Name`;
    - LF line endings; descriptions double-quoted, other fields bare; zero-padded `MM/DD/YYYY`; member `ALEX SAMPLE`;
    - one `Pending` row, two byte-identical rows, and one credit (Debit empty, Credit like `-25.00`);
    - descriptions with a comma, with `""` inside, and one UTF-8 merchant (`CAFÉ DU MONDE`).
  - **`desert-financial.csv`:**
    - the 14-column header `"Transaction ID","Posting Date","Effective Date","Transaction Type","Posting Status","Amount","Check Number","Reference Number","Description","Transaction Category","Type","Balance","Memo","Extended Description"`;
    - every field double-quoted, CRLF line endings, unpadded `M/D/YYYY` dates;
    - signed 5-decimal amounts (`-42.50000`), credits included; 10-digit reference numbers;
    - Transaction IDs with commas inside the quotes, like `"20261201 1234567 1,234 12,345,678,901"`.
  - **`edge-cases.csv`:**
    - header `Date,Description,Amount,Reference Number`;
    - one `$1,500.99` amount in quotes, a `0.00` row, a reference of `0` (which falls back to a hash), a blank reference, and a row with too few fields.

  Nothing in these files may come from a real export (Global Constraints).

- [ ] **Step 3: Generate and spot-check.** Run: `/usr/local/opt/php@8.3/bin/php scripts/parity/expenses-csv.php src/lib/expenses/fixtures > src/lib/expenses/fixtures/expenses-csv.golden.json`. Check by eye that:
  - Capital One has 5 rows and Citi has no Pending row;
  - Citi's identical pair has two different reference numbers;
  - Desert's rows use their Reference Numbers and none are credits;
  - the edge-case `0` reference became a 32-character hash.

- [ ] **Step 4: Commit** the script, the fixtures and the JSON with the message "Add invented bank CSV fixtures and PHP-generated import goldens".

---

### Task 8: PHP-compatible CSV helpers and dates

**Files:**
- Create: `src/lib/expenses/csv/phpCompat.ts`, `src/lib/expenses/csv/csvDate.ts`, with tests `phpCompat.test.ts`, `csvDate.test.ts`

**Interfaces:**
- Consumes: Task 7's golden JSON; `intRound`; `isYmd`.
- Produces:

```ts
export function phpFloat(s: string): number;      // PHP (float) cast of a string
export function phpTrim(s: string): string;       // trims only " \t\n\r\0\x0B"
export function asciiLower(s: string): string;    // A–Z only, like PHP 8's strtolower
export function amountCents(raw: string): number; // intRound(Math.abs(phpFloat(raw)) * 100)
export function readCsvDate(s: string): Ymd | null; // 'YYYY-MM-DD' or 'M/D/YYYY' (1–2 digit month and day), a real date; else null
```

`phpFloat` reads optional leading whitespace, an optional sign, digits with an optional `.`, and an optional exponent. It returns 0 when there is no number, and ±`Infinity` past the double range, as PHP does.

- [ ] **Step 1: Write the failing tests**:
  - `matches PHP's float cast`: every `floatCast` golden;
  - `matches PHP's cents`: every `cents` golden;
  - `phpTrim leaves non-breaking spaces`: `' x '` gives `' x'`;
  - `asciiLower leaves non-ASCII`: `'ÉDate'` gives `'Édate'`;
  - `readCsvDate`:
    - `'2026-12-06'` gives `2026-12-06`;
    - `'12/09/2026'` gives `2026-12-09`;
    - `'12/9/2026'` gives `2026-12-09`;
    - `'2/30/2026'`, `''`, `'Dec 9 2026'`, `'2026/12/09'`, `'12/9/26'` and `'12-09-2026'` give null.

  Run: `npx vitest run src/lib/expenses/csv`. Expected: FAIL.

- [ ] **Step 2: Implement.** Run the tests. Expected: PASS.

- [ ] **Step 3: Commit** with the message "Add PHP-compatible amount, trim and date helpers for CSV import".

---

### Task 9: Parse a bank CSV

**Files:**
- Modify: `package.json` and `package-lock.json`: `npm install papaparse@^5.7.2 hash-wasm@^4.13.0` and `npm install -D @types/papaparse`
- Create: `src/lib/expenses/csv/parseBankCsv.ts`, with tests `parseBankCsv.test.ts` and `realExports.test.ts`

**Interfaces:**
- Consumes: Task 8; Task 7's fixtures and golden; `Ymd`.
- Produces:

```ts
export const CSV_UNREADABLE = 'Could not read the file.';
export const CSV_EMPTY = 'The file appears to be empty.';
export const CSV_NO_COLUMNS = 'Could not detect Date, Description, or Amount columns in this file.';
export interface CsvColumns { date: number; merchant: number; amount: number; reference: number | null; status: number | null }
export interface CsvRow { date: Ymd; merchant: string; cents: number; referenceNumber: string }
export type ParsedCsv =
  | { ok: false; feedback: string }
  | { ok: true; columns: CsvColumns; rows: CsvRow[]; passedFilters: number; unreadableDates: number };
export function splitCsv(text: string): string[][];       // BOM stripped, then Papa with the design's pinned options
export function parseBankCsv(text: string): Promise<ParsedCsv>; // design steps 1–9
```

The rules are the design's "Splitting rows" and steps 1–9 of "Parse rules", exactly. Notes:
- `splitCsv` calls `Papa.parse(text, { delimiter: ',', quoteChar: '"', escapeChar: '"', header: false, dynamicTyping: false, skipEmptyLines: false })` and returns `data`.
- An empty `data` array gives `CSV_EMPTY`.
- The hash key is the row's fields joined by `|`, untrimmed, plus `|` and the occurrence count. Hash it with `xxhash128` from `hash-wasm`.
- `unreadableDates` counts rows skipped at step 7.
- Rows whose cents are not a safe integer are skipped like zero amounts.

- [ ] **Step 1: Write the failing tests** in `parseBankCsv.test.ts`:
  - **`matches the PHP goldens for every fixture`:** for each file in the golden, `parseBankCsv(fixture text)` gives the same feedback, columns, `passedFilters` and rows, with `unreadableDates` 0.
  - **Header detection** (§5.3 #3, #4, #15, #16): `Date/Description/Amount`; `Transaction Date/Merchant/Debit`; `Posting Date`; `Posted Date/Payee/Amount`. The first candidate wins when two headers match (`Date` beats `Posted Date`). Headers are trimmed and lowercased. `Posting Status` isn't a status column.
  - **Rules:**
    - status `Cleared`/` cleared ` kept and `Pending` skipped (§5.3 #30);
    - negative amounts made positive (§5.3 #5);
    - credits skipped only in a file with negatives (§5.3 #16, #17);
    - zero rows skipped (§5.3 #13);
    - `$1,500.99` gives 150099 (§5.3 #14);
    - short rows skipped;
    - a bank reference used as-is when present (§5.3 #21);
    - identical rows get different references (§5.3 #22);
    - `"0"` and blank references hash.
  - **`unreadable dates are skipped and counted`:** a blank date and `Dec 9 2026` skip 2 rows. An identical later row with a good date still gets occurrence 1, so the counter only counts rows that reach step 9.
  - **`passedFilters counts rows before the credit, zero and date skips`.**
  - **`a BOM is stripped`:** Citi's layout with `﻿` before `Status` still detects the status column and skips the Pending row.
  - **`known differences from fgetcsv`:** documents Papa's result for `"a\"b"` and for `x, "y"`. These assert today's behavior so a Papa upgrade that changes it is noticed.
  - **`files the parser wasn't written for`:**
    - `''` gives `CSV_EMPTY`;
    - a header-only file gives `ok` with 0 rows and `passedFilters` 0;
    - `Date;Description;Amount` gives `CSV_NO_COLUMNS`;
    - `%PDF-1.7` plus binary-looking text gives `CSV_NO_COLUMNS`;
    - a fourth bank's headers (`Trans. Date,Details,Value`) give `CSV_NO_COLUMNS`.
  - **`absurd amounts`:** `1e30` and `INF` are skipped.

  And `realExports.test.ts`:

```ts
const dir = process.env.ASTUTE_BANK_CSV_DIR;
describe.skipIf(!dir)("the author's real exports", () => {
  it('match the old PHP parser row for row', async () => {
    const php = process.env.PHP_BIN ?? '/usr/local/opt/php@8.3/bin/php';
    const golden = JSON.parse(execFileSync(php, ['scripts/parity/expenses-csv.php', dir!], { encoding: 'utf8' }));
    // for each file in golden.files: read it from dir, parseBankCsv, expect the same feedback, columns,
    // passedFilters and rows. Writes nothing.
  });
});
```

  Run: `npx vitest run src/lib/expenses/csv`. Expected: FAIL (module missing), with the real-exports test skipped.

- [ ] **Step 2: Implement.** Run the tests. Expected: PASS, real exports skipped.

- [ ] **Step 3: Run against the real exports.** The controller runs this; it needs the author's files: `ASTUTE_BANK_CSV_DIR=$HOME/Downloads/Examples npx vitest run src/lib/expenses/csv/realExports.test.ts`. Expected: PASS for all three files. Don't paste its output anywhere committed.

- [ ] **Step 4: Commit** with the message "Parse bank CSVs with Papa Parse and the old reference numbers".

---

### Task 10: Review and import

**Files:**
- Create: `src/lib/expenses/csv/importReview.ts` and `importReview.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 4 (`unreadableDatesText`) and 9; `latestCategoryForMerchant`.
- Produces:

```ts
export const ALREADY_IMPORTED = 'All transactions in this file have already been imported.';
export interface NewImportRow extends CsvRow { category: SpendingCategory | null }
export interface ImportMatch {
  expenseId: number; expenseMerchant: string; expenseDate: Ymd;
  csvMerchant: string; csvDate: Ymd; amount: number; referenceNumber: string;
}
export interface ImportReview { newRows: NewImportRow[]; matches: ImportMatch[]; feedback: string | null }
export function buildReview(db: Db, accountId: number, parsed: Extract<ParsedCsv, { ok: true }>): Promise<ImportReview>;
export interface ImportResult { imported: number; matched: number; skipped: number }
export function importReviewed(db: Db, accountId: number, rows: NewImportRow[], matches: ImportMatch[]): Promise<ImportResult>;
```

Rules:
- `buildReview` applies design steps 10–12. References are loaded once, before the rows, so two rows in one file with the same bank reference both stay, as in the old app.
- `feedback` is `unreadableDatesText(n)` when `unreadableDates > 0`. Otherwise it is `ALREADY_IMPORTED` when there are no new rows, no matches and `passedFilters > 0`. Otherwise null.
- `importReviewed`:
  - Throws `ExpenseRuleError(ACCOUNT_GONE)` when the account is missing, writing nothing.
  - Then reads the account's stored references among `rows` and drops those rows.
  - Then writes everything in one `db.transaction([...])`: an `INSERT` per remaining row (`is_imported = 1`, its reference, its category), and per match `UPDATE expenses SET is_imported = 1, reference_number = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND expense_account_id = ? AND is_imported = 0`.
  - `skipped` is the dropped rows plus the matches whose update changed nothing.

- [ ] **Step 1: Write the failing tests** (port reference §5.3 #6–#11, #18, #20, #23–#29, #31):
  - `matches a hand entry by amount and leaves the other row new` (#6, #23): the match carries both merchants and dates.
  - `one hand entry consumes one row; two entries match two rows` (#27, #28).
  - `the pool is per account` (#31); `the pool is in id order`.
  - `guesses categories from any account, skipping uncategorized` (#7, #8).
  - `skips references already stored in this account only`; `re-importing the same file gives ALREADY_IMPORTED` (#20).
  - `the date message wins over ALREADY_IMPORTED`.
  - `a header-only file has no feedback`.
  - `imports rows as imported with their reference` (#10, #11, #18).
  - `updates approved matches and leaves the rest` (#25, #26, #29).
  - **`re-checks at import time`:** after `buildReview`, store one row's reference and mark one matched entry imported (as another Mac would). `importReviewed` imports the rest and returns `skipped: 2`, leaving those two untouched.
  - **`a match whose expense was deleted is skipped`.**
  - **`refuses a deleted account`:** throws `ACCOUNT_GONE`, and the expense count is unchanged.
  - **`writes nothing when one statement fails`:** one row's insert fails and the transaction throws, and no row from the batch is stored. For example, `cents: NaN` binds as NULL and the `amount NOT NULL` constraint rejects it; confirm the driver really fails before relying on it.

  Run: `npx vitest run src/lib/expenses/csv/importReview.test.ts`. Expected: FAIL.

- [ ] **Step 2: Implement.** Run the tests. Expected: PASS.

- [ ] **Step 3: Commit** with the message "Review and import parsed CSV rows".

---

### Task 11: Import modal

**Files:**
- Create: `src/lib/expenses/ImportModal.svelte`, `src/lib/expenses/csv/readCsvFile.ts` and `readCsvFile.test.ts`
- Modify: `src/lib/expenses/AccountHeader.svelte` (enable Import CSV), `src/routes/expenses/+page.svelte`, `src/routes/+layout.svelte` (ignore file drops outside the zone)

**Interfaces:**
- Consumes: Tasks 4, 9 and 10; `open` from `@tauri-apps/plugin-dialog`; `TauriFileStore` (`stat`, `readText`); `Modal` (wide, children, onclose); `Checkbox`.
- Produces:

```ts
export const MAX_CSV_BYTES = 2 * 1024 * 1024;
export const CSV_TOO_LARGE = 'This file is over 2 MB. Choose a bank export under 2 MB.';
export function csvSizeError(bytes: number): string | null;        // CSV_TOO_LARGE above MAX_CSV_BYTES, else null
export function decodeCsvBytes(bytes: Uint8Array): string | null; // TextDecoder('utf-8', { fatal: true }); null if not UTF-8
export function isFileDrag(types: readonly string[] | undefined): boolean; // includes 'Files'
```

- [ ] **Step 1: Write the failing tests** in `readCsvFile.test.ts`:
  - `csvSizeError`: `MAX_CSV_BYTES` gives null, `MAX_CSV_BYTES + 1` gives `CSV_TOO_LARGE`;
  - `decodes UTF-8`, `refuses Latin-1 bytes` (`[0x43, 0x41, 0x46, 0xC9]`), `keeps a BOM for splitCsv to strip`;
  - `isFileDrag` on `['Files']`, `['text/plain']` and `undefined`.

  Run: `npx vitest run src/lib/expenses/csv/readCsvFile.test.ts`. Expected: FAIL.

- [ ] **Step 2: Implement** the three helpers. Run the test. Expected: PASS.

- [ ] **Step 3: Build the modal** from reference §3.10, with copy verbatim except the deliberate differences. The account picker is not ported: Import is only offered on account tabs.
  - **The drop zone** is a button showing `Choose a CSV file` and `Drag and drop or click to browse` (or the chosen file's name).
    - Clicking opens `open({ multiple: false, directory: false, filters: [{ name: 'CSV', extensions: ['csv', 'txt', 'CSV'] }] })`. Then `csvSizeError` on `stat`'s size. Then `readText`: null gives `CSV_UNREADABLE`.
    - Dropping a file runs `csvSizeError(file.size)`, decodes it with `decodeCsvBytes` (null gives `CSV_UNREADABLE`), and stops the event.
    - Either path then runs `parseBankCsv` and `buildReview` for the tab's account, showing the reference's parsing state meanwhile.
  - **`+layout.svelte`:** `<svelte:window>` `dragover` and `drop` handlers call `preventDefault()` when `isFileDrag(event.dataTransfer?.types)`, so a stray drop never loads a file in the webview. Other drags, such as plan-item sorting, are untouched.
  - **Review:**
    - `feedback` in the amber box, with the upload zone still shown when nothing is left to review (§3.10);
    - `importCountsText`;
    - the "Matched to your entries" table (`Your entry`, `CSV transaction`, `Amount`) and the "New transactions" table (`Date`, `Merchant`, `Amount`, `Category`), each row with a checkbox, all ticked by default;
    - a select-all checkbox on the new rows; unticked rows dimmed;
    - dates as raw `YYYY-MM-DD` (§3.10); category chips in `CATEGORY` colors, or `Uncategorized`;
    - the checkboxes are labeled for screen readers, for example `Import {merchant} {date}`.
  - **`importButtonText(n)`** runs `importReviewed`. It is disabled when nothing is ticked, while it runs, or in read-only. On success the modal closes and the page refreshes; if `skipped > 0`, the page shows `skippedAtImportText(skipped)` above the list until the next tab change.
  - **Cancel**, Escape, X and backdrop all clear the review (difference 12).

- [ ] **Step 4: Check.** Run: `npm test && npm run check`. Expected: all pass, 0 errors, 0 warnings.

- [ ] **Step 5: Commit** with the message "Add the CSV import modal".

---

### Task 12: Hand test in the app, and docs

**Files:**
- Modify: `CLAUDE.md` (directory map)
- Create: `docs/superpowers/notes/<YYYY-MM-DD>-expenses-decisions.md`, named for the day it is written: rulings and deferred minors from the ledger, as in plans 1 and 2. No bank data in it.

- [ ] **Step 1: Hand test.** Run `npm run tauri dev` with the isolated config on a scratch file. Never use the author's real file for these steps. Drive scripts that write first assert that `h.view().targetPath` is a scratch file.
  1. **Accounts:** Get started, then "+ New account" with rename (typing replaces `New`), rename, and delete through the modal. Deleting the selected account goes to All.
  2. **Add:** add one expense in each category, with `$1,234.56`. Leaving the merchant field fills the category from an earlier expense with that merchant, and only when the category is empty.
  3. **List:** edit a row, change its category, remove it, and load more with 30 or more expenses. Tab changes reset paging.
  4. **Uncategorized:** categorize one of several same-merchant expenses, then "Categorize all". Repeat with "No thanks".
  5. **Totals:** this month, the chips (a click shows the category label tab), and Previous months.
  6. **Import, each invented fixture:** the counts and rows match the golden. Importing the same file again shows "All transactions in this file have already been imported."
  7. **Import, the author's real exports** into a scratch file (the author runs these steps, or watches): Capital One 4 rows, Citi 102, Desert Financial 21. A second import shows the already-imported message. A dropped file works the same as a chosen one. A file dropped outside the zone does nothing.
  8. **A hand entry** with the same amount as a CSV row shows as a match. Unticking the match leaves the entry hand-entered.
  9. **Read-only:** every control is disabled and the data still shows.
  10. **Another file:** opening another file shows its data.
  11. **The webview:** `hash-wasm` runs in the Tauri webview; the import computes references.
  12. **Acceptance, by the author:** import a recent export from each bank into a copy of their real file made with Save As. Rows they already imported in the old app don't appear as new.
- [ ] **Step 2: Docs.**
  - Add `src/lib/expenses/` (expenses and accounts, totals, form checks, the page components) and `src/lib/expenses/csv/` (bank CSV parsing, PHP-compatible helpers, review and import) to CLAUDE.md's directory map.
  - Update the `src/routes/` line: Expenses is ported.
  - Add `scripts/parity/expenses-csv.php` to the parity line if it lists scripts.
- [ ] **Step 3: Run everything.** Run: `npm test && npm run check && cargo test --manifest-path src-tauri/Cargo.toml`, then the real-exports test as in Task 9 Step 3. Expected: all pass.
- [ ] **Step 4: Commit** with the message "Record the Expenses hand test, decisions and docs".
