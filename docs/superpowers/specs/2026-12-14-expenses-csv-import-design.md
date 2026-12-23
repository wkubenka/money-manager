# Expenses and CSV import: design (Phase 3, plan 3)

Phase 3, plan 3 of 4 in `2026-12-07-local-file-rewrite-design.md` (the main spec). This doc adds what the brainstorm settled on top of the main spec's Expenses line and its "CSV import parity" section. Where they disagree, this doc wins.

## Intent

Port the Expenses page and the bank-CSV import from the old app, so the author can keep tracking spending in the new app.

The import's first job is to recognize everything the author already imported in the old app. Their expenses moved over through the JSON backup import with their old reference numbers (`importBackup.ts` keeps `is_imported` and `reference_number`). If the new import computes a different reference number for a row the old app imported, it offers that row again, and the first import after the move doubles their spending.

The author imports from three banks: **Desert Financial, Citi and Capital One**. One real export from each was inspected for this design (see Findings).

## Goals

- The Expenses page as in the old app: account tabs, Uncategorized and category tabs, this month's totals and earlier months, add, edit, delete, categorize, bulk-categorize, and account create, rename and delete.
- CSV import as in the old app: column detection, re-import detection by reference number, matching hand-entered expenses by amount *(and since 2026-12-23 by date, see step 11)*, a review step with selectable rows, and categories guessed from earlier expenses with the same merchant.
- Reference numbers identical to the old app's for every row of the author's three banks' exports.

## Non-goals

- New import features: column mapping, per-row category choice in the review, other banks' quirks, OFX/QFX.
- Changing the old rules that look odd but are harmless (listed under Parity quirks). Fixing them is a separate decision.
- A schema change. Schema v1 already has `expense_accounts` and `expenses` and both indexes. `docs/astute-file-format.md` needs no change unless the builder finds its prose out of date.

## Anti-goals

- **Duplicates on the first import after the move.** This is the failure that matters most.
- **The author's bank data in git.** The repo (wkubenka/money-manager) is public, and the exports hold the author's name, card digits and transactions.
- **A transaction dropped without a word.** Where the new app skips a row the old one would have imported, it says so.

## Constraints

- Everything in CLAUDE.md: write only through `session.pinnedDb()`, `ReadOnlyError` in read-only mode, integer cents, never "budget".
- Read-only mode disables every create, edit, delete, categorize and import control (main spec).
- Keep native `<input type="date">` until issue #11.
- Money and rounding go through `src/lib/format/{money,phpMath}.ts` so the results match PHP.

## Findings: the author's three exports

Old-app logic (`CsvExpenseImporter::parse` on `main`) was run on each file without a database. Papa Parse and PHP's `fgetcsv` were compared on all three files: identical fields on every row, and identical reference numbers.

| Bank | Layout | Reference number | Old logic imports |
|---|---|---|---|
| Capital One | `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit`; LF; no quotes; dates `YYYY-MM-DD`; trailing blank line; credits in Credit with Debit empty | hash (no reference column) | 4 of 6 rows (2 credits skip as zero) |
| Citi | `Status,Date,Description,Debit,Credit,Member Name`; LF; descriptions quoted; dates `MM/DD/YYYY`; all rows `Cleared`; credits negative in Credit with Debit empty; one pair of identical rows | hash; the identical pair gets occurrences 1 and 2 | 102 of 105 |
| Desert Financial | 14 columns, every field quoted, CRLF; `Posting Date` like `M/D/YYYY` (day often not padded); signed `Amount` with 5 decimals; commas inside quoted fields | the bank's `Reference Number` (10 digits, none empty, none with a leading zero) | 21 of 31 (10 credits skip because the file has negative amounts) |

Desert's `Posting Status` column is not detected as a status column (the old match is exact on `status`), so Desert rows are never filtered by status. That is the old behavior and stays.

## Approaches

- **A. Port PHP's `fgetcsv` by hand in TypeScript.** Matches PHP's quirks exactly, including malformed quoting. It's a custom parser to write and maintain.
- **B. Read and hash in Rust** behind a Tauri command. The Rust `csv` crate doesn't follow `fgetcsv`'s quirks either, and Vitest can't call Rust, so the import logic would be split across two languages and tested less.
- **C. Use a CSV library in TypeScript: Papa Parse.** *(The author's pick.)* A maintained parser instead of a custom one. It splits a few unusual inputs differently from `fgetcsv` (listed under Known differences). None of them occur in the author's three exports, and the golden tests below would catch it if they ever did.

With C, the parse rules, matching and import are pure TypeScript, tested in Vitest like the rest of the app.

## Design

### Choosing and reading the file

- The Import modal's drop zone works both ways, as in the old app ("Choose a CSV file", "Drag and drop or click to browse"):
  - Clicking opens the native Open dialog (`@tauri-apps/plugin-dialog`, already used by `src/lib/app/fileActions.ts`), filtered to `.csv` and `.txt`, and reads the file with `FileStore.readText`.
  - Dropping a file on the zone reads the dropped `File` in the page. That works because `tauri.conf.json` sets `"dragDropEnabled": false` (for plan-item reordering), so drops reach the page. Decode its bytes with `new TextDecoder('utf-8', { fatal: true })`, so a non-UTF-8 file fails the same way on both paths.
  - Files dropped anywhere else on the page are ignored, so the webview never loads one in place of the app.
- A file that is missing or isn't UTF-8 (`readText` returns null; the decoder throws) shows "Could not read the file." (old copy). *(My call: the old app hashed raw bytes, so a non-UTF-8 file would have worked there. The author's three banks export plain ASCII.)*
- Refuse files over 2 MB, as the old app did (`max:2048` KB), with a message. *(Copy is the builder's.)*

### Splitting rows

- `Papa.parse(text, { newline: '\n', delimiter: ',', quoteChar: '"', escapeChar: '"', header: false, dynamicTyping: false, skipEmptyLines: false })`. Every option is pinned: Papa auto-detects the delimiter if it isn't given, and a guess other than comma would change the fields and so the codes. The same goes for the line break: Papa guesses one for the whole file, where `fgetcsv` splits on LF, so `newline` is `'\n'` and one trailing `\r` is stripped from each record's last field, as `fgetcsv` trims the line ending.
- Strip a leading UTF-8 BOM before parsing. *(My call: PHP kept it, which only broke header detection when the first header was the one needed; data rows and their codes are unaffected.)*
- Papa returns a trailing `[""]` row when a file ends with a newline, and `[""]` for a blank line where PHP returned `[null]`. The short-row rule below skips both, as PHP did.

**Known differences from `fgetcsv`** (accepted with approach C, documented in the parser's tests): a backslash before a quote inside a quoted field (PHP's escape character); spaces between a delimiter and an opening quote (PHP drops them); text after a closing quote; a space after a closing quote (PHP keeps it, `"abc" ,x` gives `abc `; Papa gives `abc`). On such a line the code can differ from the old app's, so the row may be offered again. The author can untick it in the review.

### Parse rules (a port of `CsvExpenseImporter::parse`)

The order matters: the occurrence counter only counts rows that reach step 9.

1. Header row: each header trimmed (PHP `trim` characters only: space, `\t`, `\n`, `\r`, `\0`, `\x0B`) and ASCII-lowercased. Columns are matched exactly, first candidate that exists wins:
   - date: `date`, `transaction date`, `posted date`, `posting date`, `post date`
   - merchant: `description`, `merchant`, `name`, `memo`, `payee`, `transaction`
   - amount: `amount`, `debit`, `total`, `charge`
   - reference: `reference number`, `transaction id`, `reference`, `ref`
   - status: `status`
   - No header row: "The file appears to be empty." Missing date, merchant or amount: "Could not detect Date, Description, or Amount columns in this file."
2. Skip a row with `fields.length <= max(dateCol, merchantCol, amountCol)`.
3. If there's a status column and the row has that field: skip unless it is `cleared` (trimmed, ASCII-lowercased).
4. `rawAmount` = PHP's `(float)` cast of the amount field with `,`, `$` and spaces removed. The cast reads the longest leading number and gives 0 when there is none (`""`, `"(12.00)"`). If any row passing steps 2–3 has `rawAmount < 0`, the file "has negative amounts".
5. In a file with negative amounts, skip rows with `rawAmount > 0` (credits).
6. `amount = |rawAmount|`; skip if 0. Cents = `phpRound(amount * 100)`.
7. Read the date (see Dates); skip and count the row if it can't be read.
8. Merchant = trimmed merchant field. Bank reference = trimmed reference field, when the column exists.
9. Reference number: the bank reference if it is truthy *in PHP's sense*: not `""` and not `"0"`. Otherwise `xxh128(key + '|' + n)`, where `key` is the row's fields as split, untrimmed, joined with `|`, and `n` counts rows with that same key so far in this file, starting at 1. Hash with `hash-wasm`'s `xxhash128` (UTF-8 in, lowercase hex out; checked equal to PHP's `hash('xxh128')` on 7 test keys including UTF-8, and on every row of the author's three exports, 142 in all, split by Papa with the options above).
10. Skip the row if that reference number is already stored on an expense in **this account**. Exact string comparison. *(PHP's `in_array` was loose, so `"0123"` equalled `"123"`; no difference for the author's banks.)*
11. Otherwise, match it against this account's hand-entered expenses (`is_imported = 0`), taken in id order, by amount only. The first unused one with the same cents becomes a match, and is used up. *(Changed 2026-12-23: only within 7 days, and an unticked match lists its row as new. See `2026-12-23-csv-unticked-matches-design.md`.)*
12. Otherwise it's a new row, with a guessed category: the category of the latest expense in **any account** with exactly the same merchant and a non-null category, by date descending, then id descending. *(The id tie-break is my call; the old query left ties unspecified.)*

### Dates

*(My call, agreed in the brainstorm.)* The old app used `Carbon::parse`, which reads almost anything and skipped a row silently when it couldn't. The new app reads:

- `YYYY-MM-DD`
- `M/D/YYYY`, month and day with one or two digits

These cover all three banks. The result must be a real calendar date (`2/30/2026` is unreadable; PHP rolled it to March 2). Any other text skips the row, and the review shows "1 row was skipped because its date couldn't be read." or "N rows were skipped because their dates couldn't be read."

Dates don't feed the codes (the key is the raw fields), so this choice can't create duplicates; it only decides which rows can be imported.

### Review and import

- Import CSV appears only on an account tab, as in the old page, and imports into that account. The old modal's account picker could never be reached (Import was only offered on account tabs), so it isn't ported.
- After reading: matched rows ("Your entry" against "CSV transaction") and new rows, **all ticked by default**, with the old counts line (":matchCount matched, :newCount new transactions found." and its two variants) and "Import :count expenses".
- Feedback: "All transactions in this file have already been imported." when nothing is left to show and some rows passed steps 2–3, as before. When rows were skipped for unreadable dates, show the date message instead, so it never claims they were imported.
- Importing creates each ticked new row in the account (`is_imported = 1`, its reference number, its guessed category or NULL) and sets each ticked match to `is_imported = 1` with the row's reference number. Everything goes in one `db.transaction(...)`, so a failure leaves nothing half-imported. *(My call: the old app didn't use a transaction.)*
- The file can reload while the review is open: the lock is released while the app is idle, so the other Mac can save in between. At import time, check again. Skip a new row whose reference number is now stored in the account, and skip a match whose expense is gone or no longer hand-entered. *(My call.)*

### The page

Same behavior, copy and layout as the old `resources/views/pages/expenses/⚡index.blade.php`, in the new app's Vault style and patterns (`src/lib/netWorth/` and `src/lib/spending/` show the split: data access, form validation, page data, components). In short:

- Tabs: All, one per account (by name), Uncategorized (with count), category tabs, "+ New account". Changing tab resets paging and closes any edit or rename.
- An account tab shows the account name, Import CSV, and an actions menu (Rename account, Delete account; deleting asks "Delete this account and all its expenses?" and cascades).
- No accounts yet: the "Get started" card that creates the first account.
- Totals for the tab: this month's total, per-category totals for this month, and earlier months (`F Y` label, total, categories over zero).
- Add expense: account, date, merchant, category (required), amount. Leaving the merchant field fills the category from the latest expense with that merchant, if the category is still empty. It skips uncategorized expenses, as the import's guess does. *(My call: the old code read the latest expense even when it had no category, and crashed.)*
- List: newest date first, then newest id; 25 at a time with more on demand. Inline edit of merchant, amount, category, date and account; delete with confirmation.
- Uncategorized tab: one-click category buttons. When other uncategorized expenses share the merchant, offer "Categorize similar expenses?" with "Categorize all" and "No thanks".

The exact rules, copy and empty states get written into a parity reference (`docs/superpowers/specs/2026-12-14-expenses-parity-reference.md`) from `main` while planning, as plans 1 and 2 did.

### Parity quirks kept

- This month's total excludes Ignored with `category != 'ignored'`, which in SQL also drops uncategorized expenses.
- Matching is by amount only, against any of the account's hand-entered expenses, whatever their date. *(Changed 2026-12-23, see step 11.)*
- "All transactions in this file have already been imported." also shows when every row was a credit.
- Desert rows aren't filtered by Posting Status (above).
- Citi's pending rows are skipped; when they clear, their text may change and they import then.

## Testing

- **Unit tests (Vitest):** every parse rule above with small inline CSV text; the PHP `(float)` cast and `trim`; dates; matching and the category guess against the better-sqlite3 test driver; import writes and the transaction. The old Pest tests (`ImportExpensesTest`, `ManageExpensesTest`, `ManageExpenseAccountsTest`) are ported case by case.
- **Golden fixtures in git:** made-up files in each bank's exact layout under `src/lib/expenses/fixtures/`: the same headers, quoting, line endings, date style, trailing blank line and credit style, with invented merchants, amounts, card digits and member name. Between them they include an identical pair, a pending Citi row, commas and a `""` inside quoted fields, and unpadded days. A file with a BOM gets its own unit test instead, because stripping the BOM is a deliberate difference from PHP: in Citi's layout PHP would miss `Status`, and in Capital One's it would read `Posted Date`. A PHP script, `scripts/parity/expenses-csv.php`, holds a database-free copy of the old `parse` (as the other parity scripts copy their formulas) and writes `expected.json`: detected columns, feedback, and each surviving row's date, merchant, cents and reference number. The TypeScript parser must produce the same.
- **The author's real exports, never in git:** a local-only test reads the folder named by `ASTUTE_BANK_CSV_DIR`, runs the same PHP script on it (`PHP_BIN`, default `/usr/local/opt/php@8.3/bin/php`), and compares in memory, writing nothing. It is skipped when the variable is unset, so CI skips it. Run it as `ASTUTE_BANK_CSV_DIR=~/Downloads/Examples npm test`.
- **Hand test in the dev app:** import each real export into a scratch file and check the counts above (4, 102, 21) and that a second import of the same file shows the "already imported" message. Also confirm `hash-wasm` runs in the Tauri webview (the app has no CSP today; a future CSP would need `'wasm-unsafe-eval'`).
- **Acceptance check by the author:** import a recent export from each bank into a copy of their real file (made with Save As) and confirm that rows they already imported in the old app don't appear as new.

## Dependencies

- `papaparse` (5.x) and `@types/papaparse`
- `hash-wasm` (4.13 or later)

## Plan shape

One plan, about the size of plan 2. The page first (data access, totals, tabs, add, edit, delete, categorize, accounts), so the author can try it before the import exists; then the import (parse rules, golden tests, review modal, writes). A decisions note in `docs/superpowers/notes/` records calls made during the build, as before.

## Left to the builder

- Component split, file names inside `src/lib/expenses/`, and how the review modal is laid out in the new style.
- How "more on demand" loads (button or on scroll).
- Copy for the 2 MB message.
- Which parts of the old Pest tests become data-layer tests and which become view-model tests.
