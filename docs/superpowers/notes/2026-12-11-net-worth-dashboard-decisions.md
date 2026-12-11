# Net Worth and Dashboard (Phase 3, plan 2): decisions and follow-ups

Recorded while executing `docs/superpowers/plans/2026-12-11-net-worth-dashboard.md` (branch `phase3-net-worth-dashboard`).

## Decisions made during execution

Each says what was decided, why, and what it costs if wrong.

1. [Pre-flight] Ruling: the toFixed/Math.round ban applies outside `src/lib/format/phpMath.ts`; inside it, numberFormat may call toFixed on a value phpRound already rounded, mirroring PHP's printf after `_php_math_round` — the plan's own Task 2 step mandates it — cost if wrong: none; the goldens check the output.
2. [Task 1] Ruling: the unverifiable mt_rand draw interleaving is not a gap; the brief fixes the recipe, not the draw order, and regeneration is byte-identical (the reviewer ran cmp) — cost if wrong: none, the goldens are self-consistent PHP output.
3. [Task 2] Ruling: accept the private fixedHalfEven in numberFormat (plain toFixed failed the golden 1000000000000000.25 @1: PHP printf rounds exact binary ties to even above the phpRound 1e15 cutoff) — the goldens are the authority — cost if wrong: none for money in range.
4. [Task 2] Ruling: toScale gives '0.00' (no sign) for a negative value that rounds to zero — Brick BigDecimal has no negative zero, so Laravel's decimal cast does the same — cost if wrong: none.
5. [Task 3] Ruling: the legend amountText is rawDollars(total) (no sign), not categoryTotalText as the dispatch said — reference lines 1010 and 1525 and section 6 item 14c; the brief's own test expects '$200,000' — cost if wrong: none.
6. [Task 5] Ruling (pre-dispatch): edit pre-fill uses numberFormat(cents / 100, 2) with commas removed (PHP number_format(x, 2, '.', '') per reference line 861), not centsToInput (String(cents/100) gives '1500.5'); the brief's Consumes list names centsToInput but its own pre-fill test wants '1500.50' — cost if wrong: none.
7. [Task 5] Ruling: harden the moved helpers despite the brief's "without changing their behavior" — requiredAmount, optionalAmount and optionalAmountOrNull refuse an amount whose cents aren't a safe integer ('1e400' gives Infinity, which JSON sends to Rust as null; '1e20' gives unsafe cents) with "That amount is too large." — the old PHP stored (int)INF = 0, which isn't worth matching, and plan forms had the same hole — cost if wrong: one extra message; planForm tests stay unchanged. The check also changes the Spending Plans form, since the helpers are shared.
8. [Task 6] Ruling (pre-dispatch): getProfile returns the defaults (65, 7, 4, 6, no birthday) when the file has no profile row, and the saves INSERT one when their UPDATE of the lowest-id row changes nothing — the old Profile::instance() was firstOrCreate — cost if wrong: none for normal files (the schema seeds the row and the importer updates it).
9. [Task 6] Ruling: intRound (Task 2) must truncate like PHP's (int) cast — phpRound leaves |x| >= 1e15 unrounded, so (int) round(1045148452160260.9) is 1045148452160260; fixed in phpMath.ts (Math.trunc after phpRound, still no -0) with a golden-derived test, and retirement.ts's local castRound dropped — later tasks (payoff, dashboard) call intRound too — cost if wrong: none; the goldens decide.
10. [Task 6] Ruling: future birthdays follow Carbon 3.11.4 (the reviewer ran it): the age truncates toward zero, so ageOn(b, t) for b > t is -(whole years from t to b), giving 2030-01-01 → -3 and 2027-01-01 → 0 against 2026-12-11; the plan's -4 and -1 test values were a miscomputed parity, not a deliberate difference, so ageOn in dates.ts and both tests were fixed; a birthday within the next year then hides the Dashboard projection, as in the old app; plan difference 8 is no longer a difference — cost if wrong: imported future birthdays only.
11. [Task 6] Ruling: accept the JavaScriptCore Math.pow last-bit gap (37 of 302 golden projections differ under JSC, none below $1B, worst 18 cents under 1e15 cents; V8 matches all 302) rather than port fdlibm pow — amounts that size show in whole dollars and no real retirement projection is that big — cost if wrong: a projection above $1B can show $1 off the old app.
12. [Task 9] Ruling: accept AccountCategoryCard.svelte at about 330 lines unsplit — plan 1's EditCategoryCard is 320, and the plan names one card file — cost if wrong: a later split.
13. [Task 11] Ruling: the add-vision input closes after a successful add, as the old app did (section 3.1 and section 6 item 38) — cost if wrong: a two-line change in VisionList.submitAdd.
14. [Task 11] Ruling: the emergency fund goal input saves on change but closes only on blur or an invalid value, so arrow-key steps don't close it mid-adjust; queued saves let the last value land — cost if wrong: small UI tweak.
15. [Task 12] Ruling: run step 1's scripted hand test now and leave the author-only checks (real mouse drag of both vision levels, the visual look including the -m-10 hero and DM Sans, the imported-backup copy vs v1.5.2) to the user after the final review — the author must do those by hand and should see the final code — cost if wrong: a finding at that point needs one more fix round.

## Differences from the old app worth knowing

1. **Future birthdays.** In the plan, difference 8 was the future-birthday negative age. It is no longer a difference: `ageOn` matches Carbon 3.11.4, where a future birthday truncates toward zero (see `src/lib/format/dates.ts`).
2. **Birthdays more than a year ahead** give a negative age, and the Dashboard still projects them, as the old PHP does. A birthday within the next year gives age 0 and hides the projection.
3. **JavaScriptCore's `Math.pow`** differs from V8's in the last bit. Under JSC, 37 of the 302 projection goldens differ, all above $1B, and the worst is 18 cents. The app runs in WKWebView (JSC) and the tests run in V8. This was accepted (decision 11).
4. **`TOO_LARGE`.** Amounts like `1e400` now show `That amount is too large.` from the shared helpers in `src/lib/forms/fields.ts`. This also changes the Spending Plans form from plan 1 (decision 7).
5. **The display font.** At the author's request, Fraunces was replaced by DM Sans for all display type: headings, hero numbers, plan names, and the Astute wordmark. This also changes plan 1's pages. Commit 45a10b1.

## Deferred follow-ups

Minor findings from the task reviews that were not fixed on this branch, then the checks the hand test left for the author.

- [Task 1] terse helper names d()/pc() in scripts/parity/net-worth-dashboard.php; null-result payoff cases use invented debts; tests 3 and 7 case names carry suffixes like "(total 50000)" and "(snowball)" — consumers iterate all cases, so names only label failures.
- [Task 2] numberFormat of |x| >= 1e21 prints "1e+21" (toFixed exponent form; unreachable for money); toScale tests lack negative/upper-case exponent cases (verified by hand); a huge exponent like 1e999999999 builds a giant string; dates parts()/monthName() don't validate (isYmd is the gate); no negative-month monthYearAfter or year-crossing ageOn test.
- [Task 3] netWorthText prints "-$0" for -1..-49 cents (the old app's `netWorth < 0 ? '-'` + format_cents(abs) does the same, so it matches); legend lacks tests for dashboard debt > 0 and netWorth debt < 0 red flags.
- [Task 4] COALESCE(?, name) treats a cast-in null name as keep; no test asserts updated_at changes; two lines about 100 characters in accounts.ts.
- [Task 5] optionalAmount/optionalAmountOrNull are near-duplicates; no tests for rate '100' / '+5' / whitespace-only name; the type-narrowing `|| 'error' in balance` is uncommented (accountForm.ts:272).
- [Task 6] golden withdrawalDashboard is never asserted; no test for profile lowest-id with two rows or updated_at changing; dashboardProjection null-birthday / age >= retirement guards are untested; intRound doesn't model PHP's (int) wraparound at >= 2^63 (document it); profileForm.ts:63 narrowing-only checks read oddly.
- [Task 7] totalMonthlyPayment/lumpSum/lumpSumMonth are not truncated like PHP int params (callers pass integer cents); toHaveProperty('name') is weaker than PHP key checks; golden JSON is untyped and narrowed with 'name' in d; numeric-string names stay strings in the Map (no observable difference).
- [Task 8] the reorder id snapshot is read outside the transaction (same as plan 1's reorderItems, single writer); the PRAGMA toggle in the orphan test lacks try/finally.
- [Task 9] RetirementEditor doesn't refresh after a failed save; hero net worth lacks font-display (the old app used Fraunces; since superseded by the DM Sans change); styling drifts (safe-withdrawal bg /10 vs 8%, caption 11px vs 10px, editor inputs not size sm, pill rounded-full vs rounded); editingId per card (up to 4 open edit rows; plan 1 pattern); add-row aria names are identical across the 4 cards; display conditions live in components (isDebt && total > 0, netWorth < 0, redundant Math.max); the cog toggle lacks aria-expanded; pageData test lacks a two-current-plans lowest-id case; Cancel during an in-flight save that then fails loses the typed values (plan 1 shares this).
- [Task 10] goalMonths 0 (hand-edited file) gives a NaN/100 EF bar; `as number` casts after the eligibility filter; dashboardData repeats AccountRow/toAccount from accounts.ts; view-model return types are inline (not named exports); test 49 dateText is computed, not a pinned literal; the lower-id EF test passes id-ordered input (precondition undocumented); `not.toContain('NaN')` can't fail on JSON.
- [Task 11] a successful vision/category add clears text typed during the write (VisionList.svelte:166-169, RichLifeVisionCard.svelte:153; plan 1 shares the pattern); a failed remove closes the modal and can drop focus to body (RichLifeVisionCard.svelte:179, VisionList.svelte:191); the goal input stays open (disabled) if editing becomes impossible; both drag handles are labeled "Drag to reorder"; a held Enter after an add reopens the add input.

Left for the author after the Task 11 hand test (the scripted hand test passed all nine items; see `.superpowers/sdd/2026-12-11-net-worth-dashboard/task-12-hand-test.md`):

- Drag both vision levels (categories and visions) with a real mouse; the hand test used synthetic drags.
- Check the visual look: the `-m-10` edge-to-edge hero, hover and focus reveal, and the DM Sans display type.
- Compare an imported real backup (a copy, never the real file) side by side with v1.5.2.
