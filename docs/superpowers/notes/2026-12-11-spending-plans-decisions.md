# Spending Plans (Phase 3, plan 1): decisions and follow-ups

Recorded while executing `docs/superpowers/plans/2026-12-09-spending-plans.md` (branch `phase3-spending-plans`).

## Decisions made during execution

Each says what was decided, why, and what it costs if wrong.

1. Ruling: T3 yieldFile check — evaluate `doc === this.doc && this.canWriteBack(doc)` AFTER the write-back (in a finally), as today; offline/conflict make it false so they stay; a throw leaves the view editable so it switches — the plan's "before" contradicted its own "those must stay" — if wrong, a failed write-back could leave the Mac editable without the lock. Fixed in the plan text (5677aeb).
2. [Task 2] Ruling: held calls are judged by document identity, not path — Save As/reload/resume/conflict resolution keep identity (calls land), another file/create/import (even same path)/close change it (refused) — the brief's 'different file' meant a different document; path comparison misfiled two cases — if wrong, a write during Save As is lost to a dialog (identity) or lands in a fresh file (path).
3. [Task 2] Ruling: Sidebar debt-check ignores DocumentChangedError — in scope since Task 2 introduced the error and Sidebar stays mounted across file switches — cost if wrong: one extra file touched.
4. [Task 6] Ruling: formatDollars shows '$0' (no minus) when a negative total rounds to zero dollars; the old app printed '−$0' for -1..-49 cents — a minus on $0 is noise and the case is a guilt-free total within 50 cents below zero — cost if wrong: a 1-character display difference from v1.5.2 in that sliver.
5. [Task 7] Ruling: CategorySummary.category is typed as the four SPENDING_CASES (typeof SPENDING_CASES[number]), not SpendingCategory — it is a subtype, so every consumer expecting SpendingCategory still accepts it, and it lets golden totals/percents be indexed without casts — cost if wrong: a later task widening it back, one-line type change.
6. [Task 10] Ruling: accept the VITEST-only vite.config.ts block (environments.ssr consumer 'client' + browser resolve conditions) so runes compile for the client in tests — it is the shape Svelte's testing docs recommend (browser conditions under VITEST), dev/build are untouched, and all 234 tests pass under it — cost if wrong: a later test that needs a package's node export gets its browser build; scope the block then.
7. [Task 11] Ruling: WindfallPanel leaves edit mode only when the save succeeded (attempt() swallows errors, so the panel records success inside the attempted action) — the brief says save → refresh → leave edit mode, but leaving on a failed save (e.g. the file went read-only) throws away what the user typed; the module rejects the same totals the Save button already blocks, so only real failures stay in edit mode — cost if wrong: a failed save leaves the editor open, user clicks Cancel.
8. [Task 12] Ruling: Task 12 modifies Button.svelte so disabled + href renders a disabled <button> (no navigation) — the brief requires 'Edit plan'/'New plan' links disabled in read-only and Task 10's Button drops disabled on its <a> branch (Task 10 minor); fixing it once in Button beats per-page workarounds — cost if wrong: one extra file in Task 12's diff.
9. [Task 14] Ruling: the inline-edit Cancel and remove-modal Cancel stay enabled in read-only (decision 12 said every button) — closing an editor/modal writes nothing and lets the user leave one stranded open when the file falls back to read-only — cost if wrong: two buttons clickable in read-only that only close UI.
10. [Task 14] Ruling: inputs are disabled only when not editable, never while a write runs (buttons still are; run()'s guard stops double submits) — the global constraint names buttons, and disabling the focused input mid-write drops focus (root cause of Important #1) — cost if wrong: text typed during a write can be cleared by the add row's success reset.
11. [Task 15] Ruling: run Task 15's docs + suites now, then the final whole-branch review and its fix wave, and only then the hand test with the user (Task 15 step 2) on the final code, committing the docs separately — the user tests once, on what will merge — cost if wrong: the hand test finds issues after the final review, needing one more fix round.
12. [Final] Ruling: fix Important #1 with session.pinnedDb() (identity captured once, refuses after the document changes; reuses the guarded paths), OpenView.docId with the layout keyed on it, pinned Dbs in this branch's pages/components and per liveQuery load; session.db keeps per-call behaviour for older callers — pins the guarantee where multi-call actions live without rewriting existing callers — cost if wrong: older callers (Sidebar, settings) keep the narrower per-call check.
13. [Final] Ruling: fix Important #2 with a lastFilled snapshot and a pure planForm helper deciding refills (refill only an untouched form; after save, refill only if fields still equal what was submitted) — also closes the two T14 refill minors — cost if wrong: none user-visible beyond the form not refilling while typed in.
14. [Final] Ruling on declined-to-judge list: all 13 items stand as the reviewer set them aside (pre-existing lock-warning remount; tab-only amount message; number input normalizing 15.0/1e1; stray guilt-free/ignored items; multiple Current badges after odd import; long Copy-of name; 1.005E0; held colour; DocumentChangedError dialog wording; held-Enter inline edit; read-only edit page; golden JSON; db.rs fmt) — each matches the old app, is plan-mandated, or is cosmetic/harmless for a reasonable user — cost if wrong: a later polish ticket.
15. [Final] Ruling: accept that a pinned Db behind a same-file lock-warning/conflict screen lets reads run and refuses writes with ReadOnlyError rather than DocumentChangedError — either way no write lands, and those screens unmount the pages — cost if wrong: a differently worded refusal dialog in a rare case.
16. [Final] Ruling: accept setting lastFilled to the submitted fields before the post-save reload (brief said after) and skipping the refill when the reload fails — the brief's order leaves the form stuck when the saved plan's fields read back differently from the typed text (e.g. '$6,000.00' → '6000') — cost if wrong: none user-visible.
17. [Final] parked — once any details field is typed in, a reload leaves the whole form alone and Save details resubmits all five fields, overwriting the other Mac's change to an untouched field — Ruling: real but deferred; whole-form submit matches the old app and per-field merge is beyond this wave — cost if wrong: a lost update to an untouched field when both Macs edit the same plan's details.
18. [Hand test] user asked to remove the number-field stepper arrows — c94508f, global rule in app.css. Ruling: one global rule rather than per-field — every number field (buffer on create/edit, windfall percents) should match the text fields — cost if wrong: none.
19. [Hand test] bf1548a drag fix — root cause from source: tauri-runtime-wry 2.13 drag-drop handler always returns true, so wry 0.58 never forwards draggingUpdated/performDragOperation to WKWebView; page gets no dragover/drop. Fix: window dragDropEnabled false (nothing uses Tauri file-drop events); config test RED→GREEN. Ruling: disable Tauri's handler rather than force Sortable's pointer fallback — fixes the cause for any HTML5 drag in the app and keeps the native drag image — cost if wrong: plan 3 can't use Tauri's file-path drop events (HTML5 file drop still works).

## Deferred follow-ups

Minor findings from the task reviews and the final review that were not fixed on this branch. Those marked resolved were fixed later on the branch.

- [Task 1] stray cargo-fmt reflow of open()'s execute_batch line in src-tauri/src/db.rs.
- [Task 2] pages remount on targetPath, not document identity — create/import over the open file's own path keeps stale page/form state (version bump reloads data only); Save As remounts and drops unsubmitted input. Fix would expose a doc id on OpenView and key on it. — **resolved by 9b89ca4 (pages remount on document identity, OpenView.docId)**
- [Task 2] settings/file page logs DocumentChangedError as 'could not read the file summary' when closing/switching with pending changes (same one-line ignore as Sidebar).
- [Task 2] no test for a held call through an open that fails after close (abandon path); handled by doc=null.
- [Task 2] switch tests 1 and 8 inline the INSERT instead of the addPlan helper.
- [Task 3] session.ts activate saveState line is a dense nested ternary; non-unreachable reasons silently map to 'held'.
- [Task 3] offline test 'comes back read-only if the other Mac took the file meanwhile' doesn't assert saveState 'held'.
- [Task 3] no test for a throwing yield write-back behind a lock warning (viewBehindWarning patched).
- [Task 3] cancelLockWarning comment ('its changes were written back meanwhile') now stale.
- [Task 3] yield-failure test stubs console.error without asserting it was called.
- [Task 4] folder-of-target via lastIndexOf('/') is nonsense for a slash-less path (falls back safely to unreachable).
- [Task 4] no test pins reconnect on an offline, non-pending document whose target was deleted (now rejects not-found).
- [Task 5] json_encode without JSON_PRESERVE_ZERO_FRACTION (5.0 → 5; harmless for JS; percentText carries the string form).
- [Task 5] formatCents fixture has duplicate entries for 0 and 1 (range + extras).
- [Task 6] formatPercent uses String(); only suits already-rounded percents (PHP precision=14 differs on unrounded floats). Callers pass categoryPercent's 1-decimal values.
- [Task 6] dollarsToCents loses precision above ~9e13 dollars; exponent path uses float rounding (1.005e0 → 100 vs PHP 101) — plan-mandated, exotic input.
- [Task 6] no direct unit tests for isNumeric/dollarsToCents edge forms beyond the golden set.
- [Task 7] tests mask -0 with '+ 0' (brief-mandated); Object.is(...,0) would pin the normalization.
- [Task 7] no direct unit test of summarize ordering/healthy wiring outside the golden loop.
- [Task 7] categoryPercent doesn't guard negative income (old app never allows it).
- [Task 8] copyPlan returns a stale lastInsertId if the source is deleted between the existence check and the transaction (check results[0].rowsAffected); makeCurrent silently succeeds on a vanished id.
- [Task 8] deletePlan's only-plan check is read-then-write outside exclusive; two concurrent deletes of 2 plans could leave zero (one-statement guard: DELETE … AND (SELECT COUNT(*)…) > 1).
- [Task 8] reorderItems doesn't reject non-planned categories (old app 422'd guilt_free reorder).
- [Task 8] addItem gives 'ignored' the guilt-free message; untested.
- [Task 8] addItem after a concurrent plan delete surfaces raw FOREIGN KEY error instead of PLAN_GONE; single-statement transaction could be execute.
- [Task 8] no tests for makeCurrent(999)/deletePlan(999), reorder duplicates/empty list, addItem('ignored').
- [Task 8] invariants.ts ENSURE_CURRENT_PLAN doc says 'exactly one' but guarantees at least one.
- [Task 9] planForm.ts casts results 'as { cents: number }' instead of narrowing.
- [Task 9] misc percent '-0' returns -0 (harmless; stored as 0).
- [Task 9] huge amounts ('1e400' → Infinity, > safe-integer cents) pass validation; no upper bound rule — would reach the db as a non-finite/unsafe value.
- [Task 9] JS trim() strips more Unicode whitespace than PHP trim.
- [Task 9] no test that a field with several failing rules reports only the first; no '-0'/'1e3'/'+5' validation tests.
- [Task 10] liveQuery doesn't cancel a load in flight when the view leaves 'open' — a late ordinary error sets error with no document showing (seq++ in the not-open branch).
- [Task 10] liveQuery runs load inside the $effect, so reactive reads before load's first await become silent effect deps; untrack(run) would make 'reloads on targetPath/version only' explicit.
- [Task 10] no tests for 'not-open keeps data, next open reloads' or 'no load after stop()'.
- [Task 10] sortable insertBefore throws NotFoundError if the saved sibling is removed mid-drag (re-render during drag); guard and skip.
- [Task 10] sortable update ignores a changed handle; container's element children must be exactly the rows (document).
- [Task 10] Button href branch drops disabled/onclick — a disabled link Button still navigates. — **resolved in Task 12 (disabled + href renders a disabled button)**
- [Task 10] TextField without label has no accessible name beyond placeholder; error <p> has no role=alert.
- [Task 10] Modal overlay bg-black/60 is not a vault token (copied from LockWarning, plan-mandated); Modal can't block Escape/outside click during its own write.
- [Task 10] vite.config VITEST block applies to every test and replaces default server conditions instead of extending them; could scope to *.svelte.test.ts or spread defaultClientConditions.
- [Task 11] inputs stay editable (only Save disabled) if the document turns read-only mid-edit.
- [Task 11] getWindfallSplit throws TypeError if windfall_plan is empty; UPDATE touches 0 rows silently (migration seeds the row).
- [Task 11] a refresh from the other Mac during an edit is silently overwritten by Save.
- [Task 11] no test for an accepted 0 value (100/0/0/0); no render test of save failure.
- [Task 12] q.refresh() runs only after a successful write — a failed write (e.g. PLAN_GONE) leaves stale data to retry against; refresh in finally.
- [Task 12] modal Cancel/Escape/outside-click stay active during a write — Cancel during Copy still navigates to the new plan's edit page.
- [Task 12] focus falls to body after deleting down to one plan (trash IconButton unmounts).
- [Task 12] PlanCategoryCard bar track uses `${color}26` (assumes 6-digit hex); old page used color-mix.
- [Task 12] PageHeading actions wrapper lacks shrink-0; buttons squeeze in narrow windows.
- [Task 12] lines inside the new {#if q.data} header wrapper aren't re-indented (no formatter in CI).
- [Task 13] before the plan count loads, the page treats the count as 0 (PlanRuleError dialog backstops a 7th plan).
- [Task 13] read-only gives no hint why 'Create plan' is disabled (the shell's read-only banner covers it).
- [Task 14] details refill after save uses q.data after refresh(); a superseded or failed reload leaves pre-save values, and 'Saved.' plus a second save would write them back — await q.settled() after refresh. — **resolved by e63fa16**
- [Task 14] an item removed by the other Mac while its editor is open vanishes silently; editingId keeps the gone id.
- [Task 14] a drag during the card's own write is silently dropped (DOM restored, consistent).
- [Task 14] drag handle is focusable but has no keyboard reorder (old page same).
- [Task 14] add row clears inputs after a successful add, wiping text typed during the write (consequence of the inputs-enabled ruling); clear only if fields still hold the submitted values.
- [Task 14] details form refill after save overwrites edits typed during the write (consequence of the inputs-enabled ruling); refill only if fields still equal what was submitted. — **resolved by e63fa16**
- [Task 14] focusAfterRemove tries one neighbour; if it's in edit mode focus skips to the add-row input.
- [Task 14] Escape during an inline save closes the editor while the save commits; a failed save then leaves focus on body.
- [Task 14] adding the 15th item hides the add row, so post-add focus drops to body.
- [Final] list page delete/new-plan dialogs can retarget to a different plan if the selected one vanishes while open (capture id at open; close if gone).
- [Final] windfall panel can show 'Total: 100% — must equal 100%' when a field is blank/fractional. — **resolved by 8b2d9a6**
- [Final] after opening a different file the edit page keeps its URL and shows the same-id plan of the new file (docId remount resets state; consider redirect to /spending-plans).
- [Final] inline item editor and windfall draft keep stale values across reloads (short-lived, visible).
- [Final] ENSURE_CURRENT_PLAN doesn't set updated_at (now used by makeCurrent/deletePlan).
- [Final] leftover calls from an unmounted page after close show raw dialogs (pinned Db fix covers feature pages).

## Noticed during the hand test (not from this branch)

- A hidden or occluded window gets its timers throttled to about once a second, and with Tauri's default `backgroundThrottling` macOS 14+ may suspend the page. If that happens, autosave write-back, change polling, the idle yield and the lock heartbeat stop while the window is hidden, and after 3 minutes the other Mac sees the lock as stale. Not yet confirmed; a likely fix is `"backgroundThrottling": "disabled"` on the window.
