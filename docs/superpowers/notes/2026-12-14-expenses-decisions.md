# Expenses and CSV import (Phase 3, plan 3): decisions and follow-ups

Recorded while executing `docs/superpowers/plans/2026-12-14-expenses-csv-import.md` (branch `phase3-expenses`).

## Decisions made during execution

Each says what was decided, why, and what it costs if wrong.

1. [Pre-flight] Ruling: the parity script writes non-finite floats as the strings "INF", "-INF" and "NAN", and the TypeScript test maps them back. PHP's `json_encode` fails on INF (and `floatCast('1e309')` is INF), so the golden would otherwise be empty. Cost if wrong: a small mapping.
2. [Pre-flight] Ruling: the `cents` goldens are compared only for inputs whose PHP float times 100 is below 2^53 in magnitude. Beyond that PHP's `(int)` cast and `intRound` can differ, and the importer skips such rows as unsafe anyway. Cost if wrong: nothing for real amounts (below about $90 trillion).
3. [Pre-flight] Ruling: text that is empty after stripping the BOM is `CSV_EMPTY` whatever Papa Parse returns for it (it may return `[[""]]` for an empty string). This matches `fgetcsv` returning false on an empty file. Cost if wrong: nothing.
4. [Pre-flight] Ruling: the test "keeps a BOM for splitCsv to strip" became "a BOM never reaches the header". `TextDecoder` strips a BOM by default, which is fine. Cost if wrong: nothing.
5. [Task 3] Ruling: the expense edit form pre-fills the amount with `numberFormat(cents / 100, 2)` without commas, as the account form does, instead of `centsToInput`. `centsToInput` gives `1234.5` and the brief's own test needs `1234.50`; the old app pre-filled two decimals. Cost if wrong: nothing.
6. [Task 6] Ruling: "Load more" stays enabled in read-only mode. The design and the plan's constraints disable only the create, edit, delete, categorize, rename, account and import controls, and say "data still shows". Paging is a read, and the brief's "every control here" overreached. Cost if wrong: one `disabled` attribute.
7. [Task 7] Ruling: `.gitattributes` gets `src/lib/expenses/fixtures/*.csv -text`, and the fixtures were re-added so their bytes are committed exactly (CRLF in one, a trailing blank line in another, UTF-8 in the third). The repo's `* text=auto eol=lf` had stored the CRLF fixture as LF. The brief requires CRLF and the real export is CRLF, so the parser's CRLF path has to be pinned on every checkout. Cost if wrong: one `.gitattributes` line.
8. [Task 9] Ruling: the parser trims the date cell with the PHP-compatible trim before reading it. `Carbon::parse` accepted surrounding whitespace and the design is silent. Cost if wrong: nothing for the three banks, whose dates aren't padded.
9. [Task 9] Ruling: the real-exports test never prints field values on failure. It collects mismatches as "file, row index, field name" strings plus counts and asserts that list is empty, and its error paths (child-process stderr, JSON parse errors, read and parse throws) are scrubbed too. The repo is public and failure output lands in logs. Cost if wrong: nothing. The author's three real exports matched the PHP parser row for row.
10. [Task 12] Ruling: Task 12 was split. Steps 2 and 3 (the directory map, this note, the suites) came first as Task 12a, then the final whole-branch review and its fixes, then the hand test with the author on the reviewed code. The hand test needs the author and should run once, on the final code. Cost if wrong: one extra small docs commit.
11. [Final review] Ruling: `parseBankCsv` refuses any file where Papa Parse reports an error of type `Quotes`, with `CSV_BAD_QUOTES`. The spec assumed a malformed quote affects one line, but Papa's recovery swallows every row up to the next quote character, so later rows were dropped or merged with no message. A backslash-escaped quote is refused too; a space before an opening quote raises no error and stays an accepted difference. Cost if wrong: a file with a stray quote can't be imported until fixed by hand.
12. [Final review] Ruling: `buildReview` gives `NO_TRANSACTIONS` ("No transactions were found in this file.") when there are no new rows or matches, nothing passed the filters and no date was unreadable (a header-only file, an all-Pending Citi file, all-short rows). Review Focus 1 requires a clear message. Cost if wrong: one message the old app didn't show.
13. [Final review] Ruling: a failure while reading or decoding the file shows `CSV_UNREADABLE`, never the raw error text; a failure in the review's database read goes through `attempt()`. Cost if wrong: less detail in a rare error.
14. [PR review] Ruling: Papa's `newline` is pinned to `\n` and one trailing `\r` is stripped from each record's last field, as `fgetcsv` splits on LF and trims the line ending. Papa's guess picked one break for the whole file, so a CRLF header over LF rows merged every row into one record, and an LF header over CRLF rows left a `\r` in each last field and changed the reference. Cost if wrong: none known; PHP is the oracle on mixed files.
15. [PR review] Ruling: a space after a closing quote (`"abc" ,x`) is an accepted difference. Papa gives `abc` with no error where `fgetcsv` gives `abc `. Cost if wrong: such a row's reference differs from the old app's, so it is offered again, and the author can untick it.
16. [PR review] Ruling: `importReviewed` drops a match whose reference is already stored in the account (the same set it uses for new rows), and the match `UPDATE` adds `AND amount = ?`, so an entry whose amount was edited meanwhile isn't consumed. Both count as skipped. Without it, a row another Mac imported as new, plus the hand entry taking the same reference, stored the transaction twice. Cost if wrong: a match edited on another Mac is skipped, and the next import offers it again.

## Final review

The whole-branch review's findings were fixed in one pass: I1 (stray quote refuses the file), I2 (the no-transactions message), T11 (read errors show `CSV_UNREADABLE`), M1 (the Change category trigger's name contains its visible text), M2 (`ImportModal` keyed by account), M3 (the modal can't be dismissed during a running import), M4 (the pool-order test now tells `ORDER BY id` from `date DESC`), M5 (the real-exports test names files by position), and the docs (directory map, design spec example dates, this note). The reviewer triaged every deferred minor as "can wait" and agreed with every ruling.

## PR review

A fresh review of PR #21 was fixed in one pass: mixed line endings (decision 14), the closing-quote difference documented (15), matches re-checked at import time (16), the import modal scrolls when taller than the window, the parser's cents go through the tested rounding helper (`centsFromFloat`), the unreachable counter test renamed, the real-exports test decodes with `decodeCsvBytes`, accessibility (tab `aria-pressed`, the category label is no longer a button, the import modal's live region, the selects' linked error text), exact `papaparse` and `hash-wasm` versions, and the no-drop cursor outside the import zone.

## Checked during execution

Gaps raised while writing or reviewing, then confirmed not to be gaps.

- [Task 2] The `SPENDING_CASES` order and the `monthBounds` shape were confirmed against `category.ts` and `dates.ts`.
- [Task 10] `db.rs` `transaction()` pushes one result per statement in order and returns early on an error before `tx.commit()`, so rusqlite rolls back on drop. A failed import statement leaves nothing written.
- [Task 11] `files.rs` `read_text` is `fs::read_to_string(path).ok()`, which fails on invalid UTF-8 and gives null. A non-UTF-8 file chosen with Browse is therefore reported as unreadable, as the design's difference 5 says.

## Deferred follow-ups

Minor findings from the task reviews that were not fixed on this branch.

- [Task 1] account errors live in `expenses.ts` as the brief said; the tie test shares one `it()`; deletes are silent no-ops on missing rows.
- [Task 2] `expenseTotals` runs six sequential reads with no shared snapshot; no test for the `id DESC` tie-break within a date; `monthYearLabel` has no guard for a malformed month (hand-edited file only); no test for a non-case category in the history total (the code handles it).
- [Task 3] the long-merchant test checks only `ok === false`, not `errors.merchant === TOO_LONG`, and has no 255/256 boundary; `Number(accountId)` accepts `'3.0'` and `'1e0'` (the input is a select).
- [Task 4] `TabItem` has no category or color, so the page reads `CATEGORY[tab.category].color` for the category label; no test for the selected Uncategorized tab at count 0 (no tab shows, as in the old app); the `pageData` fallback test checks only the tab, not the totals or count.
- [Task 5] `deleteAccount` closes the modal and jumps to All even when `removeExpenseAccount` failed inside `attempt`; renaming can stay true after the account vanishes (the tab falls back to All); `AddExpenseForm`'s `let category = null` relies on evolving-let narrowing.
- [Task 6] Escape cancels a row edit (unrequested, harmless); the row's root `overflow-hidden` is on every row and may clip focus rings, though it is only needed while fading; the `+page.svelte` import order puts the category import between expenses imports; if `q.refresh()` threw in `categorize`, `fadingId` would stay set and the row stay hidden (the final review found this unreachable: `liveQuery`'s `run()` catches every error).
- [Task 7] the `cents` golden for `9999999999999999999` is PHP's 64-bit wrap and `JSON.parse` loses its precision (covered by decision 2, not compared); the fixtures have no unreadable-date or BOM rows (those are deliberate TypeScript-side differences, so PHP is no oracle).
- [Task 8] no tests pin `phpFloat` on non-golden inputs (leading `\n\v\f\t`, trailing whitespace, `-.5`, 400 digits, denormals); the reviewer checked 25 such cases against PHP by hand.
- [Task 9] no test that skipped credit and zero rows don't advance the occurrence counter (arguably unreachable, since the same key can't be both).
- [Task 10] the matched count in `importReview.ts` derives from `results.slice(fresh.length)` and needs a comment on its dependence on statement order; no `importReviewed` test with the same `referenceNumber` in both a match and a row.
- [Task 11] `+layout.svelte` imports `isFileDrag` from a feature folder; `dragleave` over child spans flickers the highlight.
- [PR review] an unticked match leaves its row unimportable while the hand entry exists, and matching ignores dates (kept quirk 16). Tracked as a GitHub issue. Fixed 2026-12-23: `docs/superpowers/specs/2026-12-23-csv-unticked-matches-design.md`.

## Hand test

Run on 2026-12-14 and 2026-12-16 in the Tauri dev app (WKWebView) with the isolated drive config, on scratch files. The author's real file was never opened.

**Driven through the dev-only bridge with invented data: all PASS, no console errors.**

1. **Accounts.**
   - "Get started" creates the first account.
   - "+ New account" focuses the rename input with "New" selected.
   - Rename works. Deleting the selected account through the modal goes to All.
2. **Add.**
   - One expense was added in each category, including `$1,234.56`.
   - Leaving the merchant field fills the category from an earlier expense, only when the category is empty.
   - Blank fields show their errors.
3. **List.**
   - Edit prefills two-decimal amounts. Change category and remove both work.
   - Load more adds 25 rows, and a tab change resets paging.
   - Escape cancels an edit, and focus returns to Edit expense.
4. **Uncategorized.**
   - Categorizing fades the row, then asks to categorize the other expenses with the same merchant.
   - "Categorize all" and "No thanks" both work, and the body is left clean.
5. **Totals.**
   - This month's total and chips are right, and a chip shows its category label tab.
   - Previous months is right.
6. **Import, the four invented fixtures.**
   - The review and the stored rows match the PHP golden: dates, merchants, cents and reference numbers. So hash-wasm runs in the webview.
   - A re-import shows `ALREADY_IMPORTED`.
7. **Import messages.** The header-only, stray-quote, Latin-1 and over-2 MB files each show their message.
8. **Dropped file.**
   - A drop on the zone reviews the same as Browse.
   - A file dropped elsewhere does nothing.
9. **Match.**
   - Unticked, the hand entry stays hand-entered and the match is offered again next time, as in the old app (reference §6 quirk 16). *(Changed 2026-12-23: its row is now listed as new.)*
   - Ticked, the entry is flagged imported with the reference, and no duplicate is created.
10. **Read-only.**
    - A planted lock from another Mac opens the file read-only. Every write and import control is disabled.
    - The data still shows, and Load more still works.
11. **Another file.** It shows its own data.

Uncategorized expenses are left out of the month and history totals, as in the old app (reference §2.2).

The hidden window never fires `requestAnimationFrame`, so the driven body checks used a timer stand-in for bits-ui's unmount. The author checked the real behavior below.

**By the author: all PASS.**

- **Real exports.**
  - The author's three bank exports were imported into a scratch file, each with the expected number of new rows.
  - A second import shows `ALREADY_IMPORTED`.
  - A Finder drag onto the zone works like Browse. A drag elsewhere in the window does nothing.
- **Real mouse and keyboard.**
  - After "+ New account", typing replaces "New".
  - After "No thanks", the page still takes clicks.
  - Focus rings on a row's buttons aren't clipped.
- **Acceptance.**
  - A recent export from each bank was imported into a copy of the author's real file. The copy was made in Finder instead of with Save As, so the original was never opened.
  - Rows already imported in the old app weren't offered again.
