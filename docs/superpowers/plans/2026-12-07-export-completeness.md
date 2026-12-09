# Export Completeness Fix Implementation Plan (Phase 0)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the current Laravel app's JSON backup include the Windfall Plan, debt payoff scenarios and the profile's emergency fund months, so a backup restores everything, and so the author can export complete data for the move to the new app.

**Architecture:** Extend `App\Services\DataExporter` and `App\Services\DataImporter` with the missing data, following their existing per-section private methods. Add a `meta.format = 2` marker so the new app can tell complete backups from older ones.

**Tech Stack:** Laravel 12, Pest 3, PHP 8.3 (run as `/usr/local/opt/php@8.3/bin/php`; the default `php` is 8.2 and can't run this project).

**Spec:** `docs/superpowers/specs/2026-12-07-local-file-rewrite-design.md` (Build order, step 0). This plan lives on the `tauri-rewrite` branch, but the work happens on `main`'s code.

## Global Constraints

- Work in a separate worktree on a branch from `main`: `git worktree add ../money-manager-export-fix -b fix/export-completeness main`. All paths below are relative to that worktree.
- Follow the project's `CLAUDE.md` (in the worktree): Pest tests in `tests/Feature/Settings/DataExportImportTest.php`, explicit return types, PHPDoc array shapes, curly braces always.
- Money stays in integer cents; enum/strategy strings stay as stored (`avalanche`, `snowball`).
- Run `vendor/bin/pint --dirty --format agent` (with the PHP 8.3 binary) before each commit.
- Do not push, merge or tag without the author's explicit go-ahead.

## Review Focus

- **Backups made before this fix** (no `windfall_plan`, `debt_scenarios` or `emergency_fund_months` keys) must still validate and import. This is covered in Task 2's backward-compatibility test.
- **A backup at an old migration that still contains windfall or debt data** has no tables for it while the import runs. Those sections must be skipped, not crash the import. This is covered in Task 2's old-migration test.
- **An out-of-range windfall percentage, unknown strategy or 0/25 emergency months** must be rejected at validation, not half-imported. This is covered in Task 2's validation tests.
- **Debt scenario order** must survive export and import, because the debt payoff page lists scenarios by `sort_order`. This is covered in the Task 1 order test and the Task 2 round trip.

---

### Task 1: Export the missing data

**Files:**
- Modify: `app/Services/DataExporter.php`
- Test: `tests/Feature/Settings/DataExportImportTest.php`

**Interfaces:**
- Produces (export JSON shape, consumed by Task 2 and by the new app's backup import):
  - `meta.format`: `2` (int)
  - `profile.emergency_fund_months`: int
  - `windfall_plan`: `{savings_percent: int, investments_percent: int, guilt_free_percent: int, debt_percent: int}` from `WindfallPlan::instance()`
  - `debt_scenarios`: list of `{name: string, strategy: 'avalanche'|'snowball', extra_payment_cents: int, lump_sum_cents: int, lump_sum_month: int, sort_order: int}`, ordered by `sort_order`, then `id`

- [ ] **Step 1: Write the failing tests** (add `use App\Models\DebtScenario;` and `use App\Models\WindfallPlan;`)

```php
test('export marks backup format version 2', function () {
    expect((new DataExporter)->export()['meta']['format'])->toBe(2);
});

test('export includes emergency fund months on profile', function () {
    Profile::instance()->update(['emergency_fund_months' => 9]);

    expect((new DataExporter)->export()['profile']['emergency_fund_months'])->toBe(9);
});

test('export includes windfall plan splits', function () {
    WindfallPlan::instance()->update(['savings_percent' => 40, 'investments_percent' => 40, 'guilt_free_percent' => 10, 'debt_percent' => 10]);

    expect((new DataExporter)->export()['windfall_plan'])->toBe([
        'savings_percent' => 40, 'investments_percent' => 40, 'guilt_free_percent' => 10, 'debt_percent' => 10,
    ]);
});

test('export includes debt scenarios in sort order', function () {
    DebtScenario::factory()->create(['name' => 'Aggressive', 'strategy' => 'snowball', 'extra_payment_cents' => 50000, 'lump_sum_cents' => 200000, 'lump_sum_month' => 3, 'sort_order' => 1]);
    DebtScenario::factory()->create(['name' => 'Baseline', 'strategy' => 'avalanche', 'extra_payment_cents' => 0, 'lump_sum_cents' => 0, 'lump_sum_month' => 1, 'sort_order' => 0]);

    $scenarios = (new DataExporter)->export()['debt_scenarios'];

    expect(array_column($scenarios, 'name'))->toBe(['Baseline', 'Aggressive']);
    expect($scenarios[1])->toBe([
        'name' => 'Aggressive', 'strategy' => 'snowball', 'extra_payment_cents' => 50000,
        'lump_sum_cents' => 200000, 'lump_sum_month' => 3, 'sort_order' => 1,
    ]);
});
```

Also extend `export includes all models with correct structure` so `toHaveKeys` includes `'windfall_plan', 'debt_scenarios'` and the meta keys include `'format'`.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `/usr/local/opt/php@8.3/bin/php artisan test --compact tests/Feature/Settings/DataExportImportTest.php`
Expected: the 4 new tests and the structure test FAIL (missing keys).

- [ ] **Step 3: Implement in `DataExporter`**

Add `'format' => 2` to `exportMeta()`, add `'emergency_fund_months' => $profile->emergency_fund_months` to `exportProfile()`, and add `'windfall_plan' => $this->exportWindfallPlan()` and `'debt_scenarios' => $this->exportDebtScenarios()` to `export()`. The two new private methods follow the style of the existing ones and return the shapes in the Interfaces block. Debt scenarios are ordered with `orderBy('sort_order')->orderBy('id')`.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `/usr/local/opt/php@8.3/bin/php artisan test --compact tests/Feature/Settings/DataExportImportTest.php`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
/usr/local/opt/php@8.3/bin/php vendor/bin/pint --dirty --format agent
git add app/Services/DataExporter.php tests/Feature/Settings/DataExportImportTest.php
git commit -m "Include windfall plan, debt scenarios and emergency fund months in export"
```

---

### Task 2: Validate and import the missing data

**Files:**
- Modify: `app/Services/DataImporter.php`
- Test: `tests/Feature/Settings/DataExportImportTest.php`

**Interfaces:**
- Consumes: the JSON shape from Task 1.
- Validation rules to add (all optional at the top level, for older backups):
  - `profile.emergency_fund_months`: `sometimes|integer|min:1|max:24`
  - `windfall_plan`: `sometimes|array`; each of its four `*_percent` keys `required_with:windfall_plan|integer|min:0|max:100`
  - `debt_scenarios`: `sometimes|array`; `.*.name` `required|string|max:255`; `.*.strategy` `required` + `Rule::in(['avalanche', 'snowball'])`; `.*.extra_payment_cents` and `.*.lump_sum_cents` `required|integer|min:0`; `.*.lump_sum_month` `required|integer|min:1`; `.*.sort_order` `required|integer|min:0`

- [ ] **Step 1: Write the failing tests**

Tests that import windfall or debt data must set `$data['meta']['migration'] = '2026_05_09_151103_add_emergency_fund_months_to_profiles_table'`. The helper's default migration predates those tables, so the import would skip them.

```php
test('import restores emergency fund months', function () {
    $data = buildValidBackupData();
    $data['meta']['migration'] = '2026_05_09_151103_add_emergency_fund_months_to_profiles_table';
    $data['profile']['emergency_fund_months'] = 12;

    (new DataImporter)->import($data);

    expect(Profile::instance()->emergency_fund_months)->toBe(12);
});

test('import restores windfall plan splits', function () {
    $data = buildValidBackupData([
        'windfall_plan' => ['savings_percent' => 20, 'investments_percent' => 50, 'guilt_free_percent' => 20, 'debt_percent' => 10],
    ]);
    $data['meta']['migration'] = '2026_05_09_151103_add_emergency_fund_months_to_profiles_table';

    (new DataImporter)->import($data);

    expect(WindfallPlan::count())->toBe(1);
    expect(WindfallPlan::first()->only(['savings_percent', 'investments_percent', 'guilt_free_percent', 'debt_percent']))
        ->toBe(['savings_percent' => 20, 'investments_percent' => 50, 'guilt_free_percent' => 20, 'debt_percent' => 10]);
});

test('import restores debt scenarios', function () {
    $data = buildValidBackupData(['debt_scenarios' => [
        ['name' => 'Baseline', 'strategy' => 'avalanche', 'extra_payment_cents' => 0, 'lump_sum_cents' => 0, 'lump_sum_month' => 1, 'sort_order' => 0],
        ['name' => 'Aggressive', 'strategy' => 'snowball', 'extra_payment_cents' => 50000, 'lump_sum_cents' => 200000, 'lump_sum_month' => 3, 'sort_order' => 1],
    ]]);
    $data['meta']['migration'] = '2026_05_09_151103_add_emergency_fund_months_to_profiles_table';

    (new DataImporter)->import($data);

    expect(DebtScenario::orderBy('sort_order')->pluck('name')->all())->toBe(['Baseline', 'Aggressive']);
    expect(DebtScenario::firstWhere('name', 'Aggressive')->only(['strategy', 'extra_payment_cents', 'lump_sum_cents', 'lump_sum_month']))
        ->toBe(['strategy' => 'snowball', 'extra_payment_cents' => 50000, 'lump_sum_cents' => 200000, 'lump_sum_month' => 3]);
});

test('import validates debt scenario strategy', function () {
    $data = buildValidBackupData(['debt_scenarios' => [
        ['name' => 'X', 'strategy' => 'random', 'extra_payment_cents' => 0, 'lump_sum_cents' => 0, 'lump_sum_month' => 1, 'sort_order' => 0],
    ]]);

    expect((new DataImporter)->validate($data))->not->toBeEmpty();
});

test('import validates windfall plan percentages', function () {
    $data = buildValidBackupData([
        'windfall_plan' => ['savings_percent' => 101, 'investments_percent' => 0, 'guilt_free_percent' => 0, 'debt_percent' => 0],
    ]);

    expect((new DataImporter)->validate($data))->not->toBeEmpty();
});

test('import validates emergency fund months range', function (int $months) {
    $data = buildValidBackupData();
    $data['profile']['emergency_fund_months'] = $months;

    expect((new DataImporter)->validate($data))->not->toBeEmpty();
})->with([0, 25]);

test('backup without windfall plan, debt scenarios or emergency fund months still imports', function () {
    $data = buildValidBackupData();
    $data['meta']['migration'] = '2026_05_09_151103_add_emergency_fund_months_to_profiles_table';

    expect((new DataImporter)->validate($data))->toBeEmpty();
    (new DataImporter)->import($data);

    expect(DebtScenario::count())->toBe(0);
    expect(Profile::instance()->emergency_fund_months)->toBe(6);
});

test('backup at an old migration skips windfall and debt data without failing', function () {
    $data = buildValidBackupData([
        'windfall_plan' => ['savings_percent' => 20, 'investments_percent' => 50, 'guilt_free_percent' => 20, 'debt_percent' => 10],
        'debt_scenarios' => [['name' => 'X', 'strategy' => 'avalanche', 'extra_payment_cents' => 0, 'lump_sum_cents' => 0, 'lump_sum_month' => 1, 'sort_order' => 0]],
    ]);

    (new DataImporter)->import($data);

    expect(DebtScenario::count())->toBe(0);
    expect(SpendingPlan::first()->name)->toBe('Imported Plan');
});
```

Extend `exported data can be re-imported identically`. In its setup:
- Set `emergency_fund_months` to 9.
- Set the windfall splits to 25/45/20/10.
- Create one debt scenario.

After the re-import, assert:
- `emergency_fund_months` is 9.
- The windfall splits are 25/45/20/10.
- The debt scenario's name and strategy match.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `/usr/local/opt/php@8.3/bin/php artisan test --compact tests/Feature/Settings/DataExportImportTest.php`
Expected: the new import and validation tests and the extended round trip FAIL.

- [ ] **Step 3: Implement in `DataImporter`**

1. **Validation:** add the rules from the Interfaces block to `validate()`.
2. **Profile:** in `importProfile()`, include `emergency_fund_months` only when the key is present and `Schema::hasColumn('profiles', 'emergency_fund_months')`.
3. **New import methods:** add `importWindfallPlan(array $data): void` and `importDebtScenarios(array $scenarios): void`.
4. **Calling them:** call both inside the existing transaction. Guard each with `Schema::hasTable('windfall_plan')` or `Schema::hasTable('debt_scenarios')`, and with the key being present in `$data`.

- [ ] **Step 4: Run the whole suite and confirm it passes**

Run: `/usr/local/opt/php@8.3/bin/php artisan test --compact`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
/usr/local/opt/php@8.3/bin/php vendor/bin/pint --dirty --format agent
git add app/Services/DataImporter.php tests/Feature/Settings/DataExportImportTest.php
git commit -m "Restore windfall plan, debt scenarios and emergency fund months on import"
```

---

### Task 3: Get the fix into the app the author uses, and export

This task is done with the author. Each outward-facing step needs their go-ahead.

- [ ] **Step 1:** Ask the author to approve merging `fix/export-completeness` into `main`. Then merge it, or open a PR if they prefer.
- [ ] **Step 2:** Ask the author how they run the app day to day.
  - **Installed release:** with their approval, tag `v1.5.2` on `main` and push the tag. The existing release workflow builds it, and the installed app auto-updates.
  - **`php artisan native:serve` from the repo:** pull `main`.
- [ ] **Step 3:** The author opens Settings → Data → Export Data, then opens the downloaded JSON to confirm it has `"format": 2`, `windfall_plan` and `debt_scenarios`. They keep the file somewhere safe, outside the repo. The new app imports it in Plan 2.
- [ ] **Step 4:** Remove the worktree: `git worktree remove ../money-manager-export-fix`.
