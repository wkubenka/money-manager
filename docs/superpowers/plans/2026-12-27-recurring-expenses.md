# Recurring Expenses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Set a monthly expense up once per account, and have it added as an ordinary expense on its day every month.

**Architecture:** Schema step 2 adds `recurring_expenses`. Pure date functions decide what's due, and `addDue` writes the expenses and the item's months in one transaction whose statements do nothing if another run got there first. `RecurringRunner` decides when to call it, from the session's view and the person's activity, never from a timer. A modal on each account's page manages the items.

**Tech Stack:** Tauri 2, SvelteKit (Svelte 5), TypeScript, Tailwind CSS 4, bits-ui, SQLite, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-recurring-expenses-design.md`

## Global Constraints

- **Never open the author's real `.astute` file with a build from this branch.** It would upgrade the file to version 2, and the installed app would then refuse it. Run the app only with `.superpowers/drive/tauri.isolated.json` and a scratch file. A script that writes first asserts that the open file is the scratch file.
- Never say "budget"; say "plan".
- Money is integer cents. An amount is more than zero.
- Schedules are monthly only. Amounts are fixed. No badge, message, estimate or confirmation when an expense is added.
- Saving an item never adds an expense dated before today.
- Schema step 1 and `v1.sql` are frozen.
- Icon-only buttons have an `aria-label`.
- The author has one Mac. Tests may use the harness's `otherMac`; no hand check needs a second Mac.

## Review Focus

- A CSV is imported after an item was added: the bank row matches the added expense instead of being listed as new. (Task 2)
- An item's account row is missing, because another program deleted it with foreign keys off: that item is skipped and the others are still added. (Task 2)
- An item was removed while its edit was open: saving says it no longer exists, and nothing is added. (Task 2)
- Adding fails: the file stays open, and the next click tries again. (Task 3)
- Another file opens while a check is waiting: the first file's items never reach the second. (Task 3)

---

### Task 1: File format version 2

**Files:**
- Modify: `src/lib/document/schema.ts`, `docs/astute-file-format.md`, `src/lib/document/fileFormat.test.ts`, `CLAUDE.md`
- Create: `src/lib/document/schema-snapshots/v2.sql` (generated), `src/lib/document/upgrade.test.ts`

**Interfaces:**
- Produces: table `recurring_expenses`; `SCHEMA_VERSION` is 2.

- [ ] **Step 1: Write the upgrade test** (`upgrade.test.ts`, issue #20). With better-sqlite3, build a file from `schema-snapshots/v1.sql` (found as `schemaSnapshots.test.ts` finds it), set `application_id` and `user_version = 1`, and insert at least one row in every table: a plan with 2 items, an emergency fund and a debt account, 2 vision categories with a vision each, an account with a hand-entered and an imported expense, and a debt scenario. Open it with `NodeDbDriver`.
  - `every row survives an upgrade from version 1`: read every version-1 table (`SELECT * … ORDER BY id`), assert none is empty, `migrate(db)`, assert `PRAGMA user_version` is `SCHEMA_VERSION`, and `toEqual` the rows read before.
  - `rebuilding a parent table inside a step deletes its child rows`: in one `db.transaction`, create `spending_plans_new`, copy the rows, drop `spending_plans`, rename. Assert `spending_plan_items` went from 2 rows to 0. This shows why the first test reads child tables.
- [ ] **Step 2: Write the failing test** in `upgrade.test.ts`, `version 2 adds recurring_expenses`: after `migrate`, inserting an item with `day_of_month` 0 or 32 rejects, one with 31 succeeds, and deleting its account leaves 0 items.
- [ ] **Step 3: Run it.** `npx vitest run src/lib/document/upgrade.test.ts`. Expected: the version 2 test fails with "no such table"; the other two pass.
- [ ] **Step 4: Add step 2 to `MIGRATIONS`**, exactly:

```ts
  [
    `CREATE TABLE recurring_expenses (${ID},
      expense_account_id INTEGER NOT NULL REFERENCES expense_accounts(id) ON DELETE CASCADE,
      merchant TEXT NOT NULL,
      amount INTEGER NOT NULL,
      category TEXT NOT NULL,
      day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
      next_due_month TEXT NOT NULL,
      last_added_month TEXT,
      ${TS})`,
    'CREATE INDEX recurring_expenses_expense_account_id_index ON recurring_expenses(expense_account_id)'
  ].map((sql) => ({ sql }))
```

- [ ] **Step 5: Write and read the snapshot.** `WRITE_NEW_SCHEMA_SNAPSHOTS=1 npx vitest run src/lib/document/schemaSnapshots.test.ts`. `git status` must show `v2.sql` as new and `v1.sql` unchanged.
- [ ] **Step 6: Update `docs/astute-file-format.md`.** Add `'recurring_expenses.category': Object.keys(CATEGORY)` to `fromCode` in `fileFormat.test.ts`. In the doc:
  - the quick reference and the script's `PRAGMA user_version` say 2, and the script has the new table and index;
  - a `### recurring_expenses` table section after `expenses`, plus rows under Relationships, Indexes, Allowed values and Version history (`2`: added `recurring_expenses`);
  - `next_due_month` means the next month to add, `YYYY-MM`, dated from `day_of_month` or the month's last day; `last_added_month` means the last month added, NULL if none;
  - under Rules: the next due month is always after the last added one, and a program that adds a due expense itself must insert it and move both months in one transaction;
  - after "How Astute opens a file": once a file is open for editing, Astute adds every expense due by today and saves the file if there were any. The added rows have `is_imported = 0`.
- [ ] **Step 7: Update `CLAUDE.md`'s migration rule:** each step runs in one transaction with foreign keys on, so rebuilding a parent table the usual way cascades its drop and deletes child rows. `upgrade.test.ts` checks that a version-1 file's rows survive.
- [ ] **Step 8: Run everything.** `npm test && npm run check`. Expected: pass.
- [ ] **Step 9: Commit.** `Add recurring_expenses to the file format, and test upgrades on a file with data`

### Task 2: What's due, and the data access

**Files:**
- Create: `src/lib/expenses/recurringSchedule.ts`, `src/lib/expenses/recurring.ts`
- Test: `src/lib/expenses/recurringSchedule.test.ts`, `src/lib/expenses/recurring.test.ts`

**Interfaces:**
- Consumes: Task 1's table.
- Produces, in `recurringSchedule.ts` (pure; never reads the clock):
  - `type Ym = string` (`YYYY-MM`)
  - `dueDate(month: Ym, day: number): Ymd`
  - `nextMonth(month: Ym): Ym`
  - `firstDueMonth(day: number, today: Ymd, lastAdded: Ym | null): Ym`
  - `dueMonths(nextDue: Ym, day: number, today: Ymd): Ym[]`
- Produces, in `recurring.ts`:
  - `interface RecurringDetails { merchant: string; category: SpendingCategory; amount: number; day: number }`
  - `interface RecurringExpense extends RecurringDetails { id: number; accountId: number }`
  - `RECURRING_GONE = 'That recurring expense no longer exists.'`, thrown as `ExpenseRuleError`
  - `listRecurring(db: Db, accountId: number): Promise<RecurringExpense[]>`, by day, merchant, id
  - `addDue(db: Db, today: Ymd): Promise<number>`: how many expenses it added
  - `addRecurring(db: Db, accountId: number, d: RecurringDetails, today: Ymd): Promise<number>`: the new id
  - `updateRecurring(db: Db, id: number, d: RecurringDetails, today: Ymd): Promise<void>`
  - `removeRecurring(db: Db, id: number): Promise<void>`

- [ ] **Step 1: Write the failing schedule tests.**

```ts
expect(dueDate('2026-12', 5)).toBe('2026-12-05');
expect(dueDate('2027-02', 31)).toBe('2027-02-28');
expect(dueDate('2028-02', 30)).toBe('2028-02-29');
expect(dueDate('2026-11', 31)).toBe('2026-11-30');
expect(nextMonth('2026-12')).toBe('2027-01');

// New items: today counts, a passed day waits for next month.
expect(firstDueMonth(27, '2026-12-27', null)).toBe('2026-12');
expect(firstDueMonth(1, '2026-12-27', null)).toBe('2027-01');
expect(firstDueMonth(31, '2027-02-28', null)).toBe('2027-02');
// The spec's three day changes on December 27.
expect(firstDueMonth(5, '2026-12-27', null)).toBe('2027-01');
expect(firstDueMonth(30, '2026-12-27', null)).toBe('2026-12');
expect(firstDueMonth(30, '2026-12-27', '2026-12')).toBe('2027-01');
// Added by a Mac whose clock was ahead.
expect(firstDueMonth(30, '2026-12-27', '2027-02')).toBe('2027-03');

expect(dueMonths('2026-11', 1, '2027-01-01')).toEqual(['2026-11', '2026-12', '2027-01']);
expect(dueMonths('2026-12', 28, '2026-12-27')).toEqual([]);
```

- [ ] **Step 2: Run them.** `npx vitest run src/lib/expenses/recurringSchedule.test.ts`. Expected: fail, no module.
- [ ] **Step 3: Implement** `recurringSchedule.ts`, using `monthBounds` for the last day.
- [ ] **Step 4: Run them again.** Expected: pass.
- [ ] **Step 5: Write the failing data tests** with `openMigratedDb()` and an account `Checking`.
  - `adds each missed month with its own date`: rent, 220000 cents, `fixed_costs`, day 1, added on `2026-12-27` adds nothing. `addDue(db, '2027-03-01')` returns 3 and the expenses are dated `2027-01-01`, `2027-02-01`, `2027-03-01`, with `is_imported` 0, `reference_number` null, and the item's merchant, amount and category.
  - `an item due today is added when it's saved`.
  - `a second run adds nothing`; `two runs at once add one expense` (`Promise.all` of two `addDue` calls).
  - `a deleted expense stays deleted`: remove it, run again on the same day, expect none.
  - `nothing due writes nothing`: spy on `db.transaction` and `db.execute`; neither is called.
  - `an amount change leaves past expenses and the schedule alone`: the added expense keeps 220000, and the next month's has the new amount.
  - `a day change follows the spec`: its three rows on `2026-12-27`, each checked by the date of the next expense that `addDue` adds. For "already added", start with day 1 added on `2026-12-01`.
  - `what was due is added with the old details before an edit`: item with day 15, saved on `2026-12-10`; `updateRecurring` on `2026-12-20` to day 25 and a new amount leaves one expense, `2026-12-15` with the old amount.
  - `an Ignored item is added as Ignored`.
  - `removing an item keeps its expenses`; `deleting the account deletes both`.
  - `editing a removed item is refused`: rejects with `RECURRING_GONE`, no expenses. `adding to a missing account is refused`: `ACCOUNT_GONE`.
  - `an item without an account doesn't block the others`: `PRAGMA foreign_keys = OFF`, insert an item for account 999, turn it back on; `addDue` adds only the valid item's expense.
  - `a later CSV import matches an added expense`: `buildReview` with a row of the same cents 2 days after gives 1 match and 0 new rows.
- [ ] **Step 6: Run them.** `npx vitest run src/lib/expenses/recurring.test.ts`. Expected: fail, no module.
- [ ] **Step 7: Implement `recurring.ts`.** `addDue` selects items joined to `expense_accounts`, works out `dueMonths`, and returns 0 without writing if there are none. Otherwise it runs one `db.transaction` with this pair for each item and month, oldest month first, and counts the inserts' `rowsAffected`. The `WHERE` makes a second, overlapping run do nothing:

```sql
INSERT INTO expenses (expense_account_id, merchant, amount, category, date, is_imported, reference_number)
SELECT expense_account_id, merchant, amount, category, ?, 0, NULL
FROM recurring_expenses WHERE id = ? AND next_due_month = ? AND day_of_month = ?;
UPDATE recurring_expenses SET last_added_month = ?, next_due_month = ?, updated_at = CURRENT_TIMESTAMP
WHERE id = ? AND next_due_month = ? AND day_of_month = ?;
```

  `addRecurring` inserts only if the account exists, then calls `addDue`. `updateRecurring` calls `addDue`, reads the item, updates it (setting `next_due_month` with `firstDueMonth` only if the day changed), then calls `addDue` again.
- [ ] **Step 8: Run both test files again.** Expected: pass.
- [ ] **Step 9: Commit.** `Work out and add due recurring expenses`

### Task 3: When the check runs

**Files:**
- Create: `src/lib/app/recurringRunner.ts`
- Modify: `src/lib/document/session.ts`, `src/lib/app/lifecycle.ts`, `src/routes/+layout.svelte`, `src/routes/+page.svelte`, `src/routes/expenses/+page.svelte`, `src/routes/net-worth/+page.svelte`
- Test: `src/lib/app/recurringRunner.test.ts`

**Interfaces:**
- Consumes: `addDue(db, today)`.
- Produces:
  - `DocumentSession.isIdle(): boolean`: the lock was let go for idleness and nothing has resumed it.
  - `DocumentSession.refreshPages(): void`: bumps the open view's `version`, so every `liveQuery` loads again; does nothing with no file open.
  - `class RecurringRunner { constructor(session: DocumentSession, today?: () => Ymd); start(): () => void; noteActivity(): void; settled(): Promise<void> }`. `today` defaults to `localToday`; `start` returns the unsubscribe.
  - `installLifecycle(session: DocumentSession, onActivity?: () => void): Promise<void>`

- [ ] **Step 1: Write the failing tests** with `makeHarness()` (its clock starts at 2026-12-07 14:32). Seed the target with an account and an item through `h.otherMac.edit`, and await both `h.session.settled()` and `runner.settled()`.
  - `opening a file adds what's due and saves it`: item with day 5 and `next_due_month` `2026-12`; after `h.advance(debounceMs)`, `h.targetRows` has one expense dated `2026-12-05`, and the view's `version` went up.
  - `opening a file with nothing due leaves it unchanged`: `hasPendingChanges` false, same `version`.
  - `read-only adds nothing until the file is editable`: open with `readOnly: true`, expect 0; open normally, expect 1.
  - `an app left open overnight adds at the next use, not at midnight`: item with day 8; `h.advance` 12 hours; expect 0 expenses and no lock file. Then `h.session.noteActivity(); runner.noteActivity();` gives one expense dated `2026-12-08` and the lock is back.
  - `the other Mac's save doesn't wake an idle file`: once idle, `h.otherMac.edit` inserts a due item; `h.advance(pollMs)`; expect 0 expenses and no lock file. Activity then adds it.
  - `a new day reloads the pages even with nothing due`: `version` goes up once after activity on the next day, and not again on more activity.
  - `a failed add leaves the file open and tries again on activity`: make `h.driver.transaction` reject once; the view is still open with 0 expenses; `runner.noteActivity()` adds 1.
  - `a check never writes to a file opened meanwhile`: the first file has a due item; start opening it, then `createFile` a second path without awaiting; the second file has 0 expenses.
- [ ] **Step 2: Run them.** `npx vitest run src/lib/app/recurringRunner.test.ts`. Expected: fail, no module.
- [ ] **Step 3: Add `isIdle` and `refreshPages`** to the session.
- [ ] **Step 4: Implement `RecurringRunner`.** It keeps `checkedDay: Ymd | null` and `shownDay: Ymd` (starts as today), and chains its checks so one runs at a time.
  - On each view: if not open, forget the key. Otherwise, when `docId`, `version` or `mode` differ from the last view, set `checkedDay` to null and queue a check.
  - `noteActivity`: queue a check if a file is open and `checkedDay` isn't today.
  - A check waits for `session.settled()`, then reads the view and today's date afresh, and stops if no file is open. If the file is editable and `isIdle()`, stop, leaving `checkedDay` null. If it's editable, run `addDue(session.pinnedDb(), day)`; an error leaves `checkedDay` null and goes to `console.error`, except `ReadOnlyError` and `DocumentChangedError`, which are silent. Otherwise set `checkedDay = day`.
  - Then, if anything was added or `shownDay` isn't `day`, set `shownDay = day` first and call `session.refreshPages()`. Setting it first is what stops a loop.
- [ ] **Step 5: Run them again.** Expected: pass.
- [ ] **Step 6: Wire it up.** In `+layout.svelte`'s `boot`, create the runner and `start()` it before `s.start()`, and pass `() => runner.noteActivity()` to `installLifecycle`. There, pointer, key and focus handlers call `onActivity` right after `session.noteActivity()`.
- [ ] **Step 7: Make the pages follow the date.** In the three pages, `today` becomes `let today = $state(localToday())`. Each `liveQuery` loader takes the date into a local, assigns it to `today`, and passes the local to the load, so the effect that runs the loader never reads `today`:

```ts
const q = liveQuery((db) => {
	const now = localToday();
	today = now;
	return loadDashboard(db, now);
});
```

- [ ] **Step 8: Run everything.** `npm test && npm run check`. Expected: pass.
- [ ] **Step 9: Commit.** `Add due recurring expenses on open and on the first use of a new day`

### Task 4: The Recurring window

**Files:**
- Create: `src/lib/expenses/recurringForm.ts`, `src/lib/expenses/RecurringModal.svelte`, `src/lib/expenses/RecurringRow.svelte`
- Modify: `src/lib/expenses/{expenseForm,expensesView,pageData}.ts`, `src/lib/expenses/{AccountHeader,DeleteAccountModal}.svelte`, `src/routes/expenses/+page.svelte`, `CLAUDE.md`
- Test: `src/lib/expenses/{recurringForm,expensesView,pageData}.test.ts`

**Interfaces:**
- Consumes: Task 2's `RecurringExpense`, `RecurringDetails`, `listRecurring`, `addRecurring`, `updateRecurring`, `removeRecurring`.
- Produces:
  - `recurringForm.ts`: `interface RecurringFields { day: string; merchant: string; category: string; amount: string }`, `EMPTY_RECURRING: RecurringFields`, `validateRecurring(f: RecurringFields): Validated<RecurringDetails, keyof RecurringFields>`, `recurringEditFields(r: RecurringExpense): RecurringFields`
  - `expensesView.ts`: `dayLabel(day: number): string`, `recurringTotalText(items: RecurringExpense[]): string`, `deleteAccountText(recurring: number): string`
  - `ExpensesPageData.recurring: RecurringExpense[]`: the shown account's items; empty on other tabs

- [ ] **Step 1: Write the failing tests.**
  - `validateRecurring`: `{ day: '31', merchant: ' Gym ', category: 'guilt_free', amount: '50' }` gives `{ day: 31, merchant: 'Gym', category: 'guilt_free', amount: 5000 }`. Empty fields give `Choose a day.`, `Enter a merchant.`, `Choose a category.` and `Enter an amount.`. Day `0`, `32` and `1.5` give `Choose a day.`; amount `0` gives `The amount must be at least $0.01.`; `ignored` is accepted.
  - `recurringEditFields`: 220000 cents gives `'2200.00'`.
  - `dayLabel`: 1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31 give `1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 31st`.
  - `recurringTotalText`: 220000 + 6500 + 5000, plus an `ignored` 9900, gives `$2,315.00 a month`; no items gives `$0.00 a month`.
  - `deleteAccountText`: 0 gives `This action cannot be undone.`; 1 gives `Its recurring expense is deleted too. This action cannot be undone.`; 3 gives `Its 3 recurring expenses are deleted too. This action cannot be undone.`
  - `loadExpensesPage`: `recurring` holds only the shown account's items, and is empty on All.
- [ ] **Step 2: Run them.** `npx vitest run src/lib/expenses`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Move the merchant, category and amount checks out of `validateExpense` into one function that both validators use, with the existing messages. `shouldFillCategory` takes `Pick<ExpenseFields, 'merchant' | 'category'>`.
- [ ] **Step 4: Run them again.** Expected: pass, with the existing expense form tests unchanged.
- [ ] **Step 5: Build `RecurringModal` and `RecurringRow`,** laid out as in the spec's sketch.
  - `Modal` with `size="wide"`, eyebrow `Recurring`, the account's name as title, and one `Close` button. Under the title, `recurringTotalText`. With no items: `No recurring expenses yet.` At the bottom: `Added to this account automatically on their day each month.`
  - Props: `open` (bindable), `db`, `accountId`, `accountName`, `items`, `editable`, `onchanged: () => Promise<void>`. It holds no copy of the items; after each write it awaits `onchanged`. Writes go through `attempt`, one at a time behind a `busy` flag, and use `localToday()` read when saving.
  - Day is a select of `1st` to `31st` with the placeholder `Day`. Category, merchant and amount controls match `AddExpenseForm`, including filling the category on leaving the merchant field. Errors show under their field and are tied to it with `aria-describedby`.
  - Edit happens in the row, seeded only when editing starts, as in `ExpenseRow`. Enter saves. Escape in any of the row's controls cancels the edit and calls `event.stopPropagation()`, so the window stays open.
  - Remove turns the row into `Remove <merchant>? Expenses already added stay.` with `Cancel` and `Remove`. This avoids a dialog over a dialog.
  - Icon buttons are labelled `Edit <merchant>` and `Remove <merchant>`. In read-only, every control but `Close` is disabled.
- [ ] **Step 6: Add it to the page.** `AccountHeader` gets `onrecurring: () => void` and a ghost `Recurring` button (icon `arrow-path`) before `Import CSV`, enabled in read-only. The page mounts the modal beside `ImportModal`, keyed by account, with `onchanged={q.refresh}`, and closes it wherever `importOpen` is closed. `DeleteAccountModal` takes `recurring: number` and uses `deleteAccountText`.
- [ ] **Step 7: Update `CLAUDE.md`'s directory map:** recurring expenses under `src/lib/expenses/`, and the runner under `src/lib/app/`.
- [ ] **Step 8: Run everything.** `npm test && npm run check && cargo test --manifest-path src-tauri/Cargo.toml`. Expected: pass.
- [ ] **Step 9: Check the real screen** with the isolated config and a new scratch file, asserting the open file first.
  - Add an item due today: it shows in the list and the month's total at once. Add one for tomorrow: nothing is added.
  - Edit a row, press Escape: the edit closes and the window stays. Press Escape again: the window closes.
  - Edit an amount, remove an item, and delete the account: the text and the results match the spec.
  - Close the file, move one item's `next_due_month` back 2 months with `sqlite3` on the scratch file, and open it: the missed expenses are there with their own dates.
  - Open the scratch file read-only: the list can be read and nothing can be changed.
- [ ] **Step 10: Commit.** `Manage recurring expenses from the account page`

## After the plan

Merging and releasing are the author's call. The release notes must say that this version upgrades the file and older versions can't open it afterwards. Closing issue #20 goes with the merge.
