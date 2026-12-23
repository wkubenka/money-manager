# CSV Unticked Matches Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Unticking a CSV match lists its bank row as a new transaction, and matches need dates within 7 days.

**Architecture:** `buildReview` pairs rows and hand entries by date and gives each match its bank row, category guess included. A new pure module, `importSelection.ts`, owns what's ticked and what the New transactions table lists, so the rules are tested outside the component. `ImportModal.svelte` only renders it.

**Tech Stack:** TypeScript, Svelte 5, Vitest with better-sqlite3.

**Spec:** `docs/superpowers/specs/2026-12-23-csv-unticked-matches-design.md`

## Global Constraints

- The window is 7 days, before or after, inclusive.
- Copy, exact: `Not a match: listed under New transactions`.
- `buildReview` never writes. `importReviewed` keeps its re-checks and its single transaction.
- No schema change. No real bank data in any file, test or commit. Never say "budget".

## Review Focus

1. **Untick, re-tick, import** must store one transaction, not two. *Task 2.*
2. **A stored entry whose date isn't a real date** must not match or throw. *Task 1.*
3. **Importing an unticked match, then importing the file again** must not offer that row again. *Task 2.*
4. **Unticking a match after clearing "select all"** must still list its row, ticked. *Task 2.*
5. **Dates across a month, a year or a clock change** must count whole days. *Task 1.*

---

### Task 1: Match by amount and closest date

*The pairing rule in this task was replaced after review: see "Dates" in the spec.*

**Files:**
- Modify: `src/lib/format/dates.ts`, `src/lib/expenses/csv/importReview.ts`
- Test: `src/lib/format/dates.test.ts`, `src/lib/expenses/csv/importReview.test.ts`

**Interfaces:**
- Produces:
  - `daysBetween(a: Ymd, b: Ymd): number`: whole days apart, never negative; `NaN` if either isn't a real date.
  - `MATCH_WINDOW_DAYS = 7`
  - `interface ImportMatch { expenseId: number; expenseMerchant: string; expenseDate: Ymd; row: NewImportRow; newRowsBefore: number }`. `row` replaces `csvMerchant`, `csvDate`, `amount` and `referenceNumber`. `newRowsBefore` is how many new rows come before it in the file.

- [x] **Step 1: Write the failing tests.**
  - `daysBetween`: `2026-01-29`/`2026-02-01` is 3 both ways round; `2025-12-31`/`2026-01-01` is 1; `2026-03-07`/`2026-03-09` is 2 (a clock change); the same day is 0; `2026-02-31` gives `NaN`.
  - `matches an entry up to 7 days either side, not 8`: a row on `2026-02-10` against entries on `02-03`, `02-17` (match) and `02-02`, `02-18` (new).
  - `the closest dates pair first`: entries 5 and 1 days from one row give the 1-day entry; one entry with rows 4 days and 0 days away goes to the later, closer row.
  - `ties go to the earlier row, then the entry added first`.
  - `an entry whose stored date isn't a real date never matches`.
  - `a match carries its row, with a guessed category and its place among the new rows`.
  - Delete `the pool is in id order`: the tie test replaces it.
- [x] **Step 2: Run them.** `npx vitest run src/lib/format/dates.test.ts src/lib/expenses/csv/importReview.test.ts`. Expected: the new tests fail.
- [x] **Step 3: Implement.** Collect every pair with equal amounts inside the window, sort by days, then row order, then entry id, and take pairs whose row and entry are both free. Then walk the rows in file order to fill `newRows` and `matches`.
- [x] **Step 4: Run them again.** Expected: pass.
- [x] **Step 5: Commit.**

### Task 2: What's ticked and what's listed

**Files:**
- Create: `src/lib/expenses/csv/importSelection.ts`
- Test: `src/lib/expenses/csv/importSelection.test.ts`

**Interfaces:**
- Consumes: `ImportReview`, `ImportMatch`, `NewImportRow` from Task 1.
- Produces:
  - `interface ImportSelection { rowOn: boolean[]; matchOn: boolean[]; unmatchedOn: boolean[] }`
  - `interface ListedRow { key: string; row: NewImportRow; on: boolean; from: 'row' | 'match'; index: number }`
  - `selectEverything(review: ImportReview): ImportSelection`
  - `listedRows(review: ImportReview, s: ImportSelection): ListedRow[]`: the New transactions table, in file order
  - `setMatch(s: ImportSelection, index: number, on: boolean): ImportSelection`
  - `setListed(s: ImportSelection, listed: ListedRow[], on: boolean): ImportSelection`: one row or all of them
  - `chosen(review: ImportReview, s: ImportSelection): { rows: NewImportRow[]; matches: ImportMatch[] }`

- [x] **Step 1: Write the failing tests:** everything starts ticked; an unticked match's row is listed in file order; re-ticking takes it out and `chosen` has it once; an unticked match whose row is also unticked is in neither list; unticking after clearing every row still arrives ticked, and does so again after untick, clear, re-tick, untick; `setListed` leaves unlisted rows alone. Against the database: importing `chosen` with a match unticked stores the row, leaves the hand entry hand-entered, and a second `buildReview` gives `ALREADY_IMPORTED`.
- [x] **Step 2: Run them.** `npx vitest run src/lib/expenses/csv/importSelection.test.ts`. Expected: fail, no module.
- [x] **Step 3: Implement.** Each function returns new state and changes nothing it's given.
- [x] **Step 4: Run them again.** Expected: pass.
- [x] **Step 5: Commit.**

### Task 3: The modal and the docs

**Files:**
- Modify: `src/lib/expenses/ImportModal.svelte`, `docs/astute-file-format.md` (the `is_imported` row), `docs/superpowers/notes/2026-12-14-expenses-decisions.md`, `docs/superpowers/specs/2026-12-14-expenses-parity-reference.md` (quirk 16)

**Interfaces:**
- Consumes: everything from Task 2.

- [x] **Step 1: Use the selection.** One `$state` `ImportSelection` replaces `rowOn` and `matchOn`. The counts line, the select-all box, the button count and the import all read `listedRows` and `chosen`. The counts line gets `aria-live="polite"`.
- [x] **Step 2: Show the note.** An unticked match shows the exact copy in place of the arrow and the bank row. The note isn't dimmed or cut off.
- [x] **Step 3: Update the docs** to the new rule, pointing at the spec.
- [x] **Step 4: Check it.** `npm run check`, `npm test`, then the real screen on a scratch file: untick, re-tick, untick both, import, import again.
- [x] **Step 5: Commit.**
