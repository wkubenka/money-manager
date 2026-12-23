# Astute Money: Local-File Desktop Rewrite

## Intent

Astute Money was built as a web service (Laravel + Livewire) and later turned into a local-only desktop app via NativePHP/Electron. It has exactly one user: the author.

The author wants their data to live in **a single file they choose**, stored on their **home server and reached over SMB**, so either of their two Macs can open it and pick up where they left off.

Alongside that, the app moves off the web-era stack. Today every click is a round trip to a PHP server bundled inside Electron, and the app still carries sessions, queue workers, users/cache/jobs tables, a service worker and a PWA manifest. The rewrite targets a stack built for a local desktop app: **Tauri 2 + Svelte 5 + TypeScript**, with the data file being a **SQLite database**.

## Goals

- All financial data lives in one user-chosen `.astute` file, normally on an SMB share.
- **Autosave**: every change is written to the file within ~1–2 seconds. No Save command and no "unsaved changes" prompt in normal use.
- On launch, the app reopens the last file. If the server can't be reached, it offers to reconnect and otherwise shows the data **read-only** as of the last time this Mac had it. It never silently shows an empty app.
- Safe on a network share: no corruption from dropped connections or partial writes, no SQLite sidecar files (`-wal`, `-shm`, `-journal`) on the share.
- Warn when the file is open on the other Mac; detect when the other Mac changed it and never silently overwrite those changes.
- **Feature parity** with the current app (see Feature Inventory), same Vault visual design, same terminology (never "budget" — always "plan").
- macOS `.dmg` built by GitHub Actions on a `v*` tag, with auto-update from GitHub Releases.
- Much smaller and faster app than the current Electron + PHP bundle.

## Non-goals

- Redesign or new features beyond the file-based document model.
- Editing while the server is unreachable (read-only fallback only).
- Merging concurrent edits made on two Macs at once. The supported pattern is one Mac at a time.
- Windows, mobile or browser versions *(Windows dropped is my call — both of the author's computers are Macs; Tauri makes adding it back later straightforward)*.
- Accounts, multi-user, or a server component of any kind.
- A migration path for other users (there are none).
- File encryption / password protection *(my call — the file lives on the author's own server)*.
- JSON export in the new app — the `.astute` file itself is the backup *(my call)*.

## Anti-goals (failure even if it "works")

- Any data loss or file corruption caused by the network share (dropped Wi-Fi, sleep mid-save, server reboot).
- Opening a fresh empty file because the share isn't mounted.
- Silently overwriting changes made on the other Mac.
- Calculations (plan percentages, debt payoff timelines, net worth, emergency fund runway) producing different numbers than the current app for the same data.

## Constraints

- Single user, two Macs, normally one at a time.
- The file lives on an SMB share on a home server. On macOS the share is mounted under `/Volumes/<Share>` and is **not** remounted automatically after a restart unless the user has set that up. A laptop away from home can't reach it.
- SQLite's documentation warns against using a database directly on a network filesystem, because SMB file locking is unreliable. **The database is never opened in place on the share.**
- macOS may ask permission before an app reads files on a network volume. That permission is tied to the app's code signature (see Release).
- Money is stored as **integer cents** everywhere. Display and input-sanitizing behavior must match `format_cents()` and `sanitize_money_input()` in `app/helpers.php`.
- Enum string values (`SpendingCategory`, `AccountCategory`, debt strategy values) stay identical so existing exports map directly.

## Approaches considered

| | Approach | Trade-offs |
|---|---|---|
| A | Keep Laravel/Livewire/NativePHP; add the file layer (NativePHP Dialog facade, point SQLite connection at a working copy, write back after each request) | Least work (days); keeps Pest suite. Keeps the heavy Electron + PHP runtime, server round trips, and web-era structure; file handling is bolted on. |
| **B** | **Rewrite as Tauri 2 + Svelte 5 + TypeScript, SQLite document file** | **~10–15 MB app, fast start, no server; native dialogs and file access via official plugins; Tailwind Vault theme carries over; Svelte templates close to Blade + Alpine. Full rewrite of ~6k lines plus tests; Flux components need replacements.** |
| C | Rewrite as Electron + TypeScript (drop PHP) | Same rewrite cost as B; one language, mature ecosystem; stays 100 MB+. Less payoff than B. |

Ruled out:

- **Browser-only PWA with the File System Access API:** Safari and Firefox can't reopen a local file on launch.
- **Flutter or .NET:** a new language, with no reuse of the existing HTML and Tailwind.
- **SwiftUI:** originally ruled out because it drops Windows. Windows is now out of scope, so it's technically viable again, but it's still not chosen. It means a new language and none of the Vault theme's HTML/Tailwind carries over, while the file handling this design needs is straightforward in Tauri.

**Chosen: B.** The app is small enough that a rewrite is a sound investment, and the document-file model is much easier to get right with no server in the middle.

## Design

### Stack (decided)

- **Tauri 2** shell, **Svelte 5** + **TypeScript** + **Vite**, **Tailwind CSS v4**.
- Official Tauri plugins: `dialog`, `store` (per-machine settings), `window-state`, `single-instance`, `updater`, `process`.
- SQLite runs in a small Rust module (`rusqlite`, bundled) holding **one connection** to the working copy, exposed as a handful of commands (open, close, select, execute, transaction, `VACUUM INTO`, inspect). *Changed from the official `sql` plugin during planning: that plugin pools several connections, which breaks multi-statement transactions and per-connection settings such as `foreign_keys`.*
- Other Rust commands, kept small: file stat/copy/atomic publish with fsync, lock-file read/write, computer name, reading a volume's SMB source, opening an `smb://` URL, revealing a file in Finder.
- The Vault theme tokens in `resources/css/app.css` are ported as-is. SortableJS (used for drag-sorting today) carries over.

### The document file

- Extension `.astute`. Format: SQLite database.
- `PRAGMA application_id` is set to a fixed Astute Money value; `PRAGMA user_version` holds the schema version.
- A `document_meta` table holds a save counter, the last-saving computer's name, and the save time, updated on every write-back.
- On open:
  - **`application_id` doesn't match:** reject with "This isn't an Astute Money file".
  - **`user_version` is newer than the app knows:** refuse with "This file was saved by a newer version of Astute Money. Please update."
  - **`user_version` is older:** run schema migrations on the working copy, then write back.

### Working copy and autosave

The app keeps one **working copy per file** in its private data directory on this Mac. It persists between sessions, alongside a small record holding the target path, the **baseline** (the target's modification time, size and save counter when this Mac last loaded or wrote it) and a **pending** flag (changes not yet written to the server).

1. **Open (server reachable):**
   - **No pending changes:** copy the `.astute` file from the share into the working copy and open it with SQLite. WAL mode is fine locally.
   - **Pending changes:** see "Pending changes" below.
2. **Change:** every write marks the document pending and (re)starts a debounce timer (~1.5 s).
3. **Write-back:** when the timer fires:
   - Check the target against the baseline (see change detection).
   - `VACUUM INTO` a local temp file. This gives a consistent, compacted, single-file snapshot with no sidecars.
   - Copy the snapshot to a temp name **on the share, in the same folder** (e.g. `.My Money.astute.tmp-<instance>`) and fsync it.
   - Atomically rename the temp file over the target. A rename within one SMB share replaces the file in one step.
   - Record the new baseline and clear the pending flag.
4. **Flush on exit:** closing the window, quitting or switching files waits for a pending write-back first.
5. **Status:** a small indicator (e.g. sidebar footer) shows *Saved · last saved on MacBook Pro, 2 min ago* / *Saving…* / *Can't reach server*. The window title shows the file name.
6. **Cleanup:** on open, delete leftover `.<name>.tmp-*` files older than a few minutes. Dropped connections can leave them behind.

### Server unreachable: read-only fallback

**At launch, the last file's path isn't reachable:**

1. **Reconnect.** When a file is first opened from a network volume, the app records the volume's SMB source (e.g. `smb://server/Share`) with the path in per-machine settings. It tries to mount the share by opening that URL; macOS mounts it using Keychain credentials and may prompt. It then waits briefly for the path to appear.
2. **Still unreachable and a working copy exists:** open the working copy **read-only**, with a persistent banner: "Can't reach **server**. Showing your data as of \<last saved time\>, read-only. **Reconnect**." All edit controls are disabled. If the working copy holds pending changes, the banner also says: "Includes changes from this Mac that haven't been saved to the server yet."
3. **No working copy** (e.g. first use on this Mac): a screen saying "Can't reach **My Money.astute** on \<server\>." with **Reconnect**, **Open another file…** and **Create a new file…**. Never auto-create.

**The server drops during a session:**

- **Changes already made stay safe.** The write-back fails, the status shows *Can't reach server*, and the changes stay in the working copy, marked pending.
- **The app goes read-only** with the same banner. It retries on a timer and on **Reconnect**.
- **When the server is back,** pending changes are resolved as below, and then the app becomes editable again.

**Quitting with pending changes:** the app says "Some changes haven't reached the server yet. They're kept on this Mac and will be saved the next time you open the file while connected." It then quits.

**Pending changes:** whenever the server becomes reachable with pending changes in the working copy:

- **The target still matches the baseline** (nobody changed it): write back as normal.
- **The target changed:** show the conflict dialog (below).

### The other Mac: lock file and change detection

On SMB there's no sync delay, so both Macs see the file and its lock immediately.

**Lock file:** while a file is open and editable, the app keeps a small sidecar `My Money.astute.lock` next to it. It contains the computer name, an instance id and a heartbeat timestamp, refreshed about every 30–60 seconds, and is deleted on clean close. On open, if a lock from a *different* computer has a fresh heartbeat, the app warns:

> "My Money.astute is open on **MacBook Pro** (last active 1 minute ago). Opening it here too can cause one Mac's changes to be lost. **Open anyway** / **Open read-only** / **Cancel**"

A lock whose heartbeat is older than a few minutes (left by a crash or sleep) is ignored and replaced.

**Lock release when idle:** after a period of no activity (roughly 15 minutes, builder's call), the app writes back anything pending, deletes its lock and stops the heartbeat. Any later activity re-checks the file (reload if changed) and retakes the lock. A Mac left running with the app open therefore doesn't block the other one, and it doesn't show stale data when you return to it.

**Watching the file:** the app compares the target's modification time and size with the baseline when the window regains focus and on a periodic poll. If the target changed and nothing is pending here, it reloads automatically (copy in, reopen, refresh the screen) and briefly shows "Loaded changes from MacBook Pro." Nothing of this Mac's is lost, because its work is already in the file.

**Change detection before writing (the safety net):** before each write-back, compare the target with the baseline. If both this Mac and the target changed, stop autosaving and ask:

> "My Money.astute was changed on **MacBook Pro** while this Mac had unsaved changes. **Use theirs** (your changes are kept as a copy) / **Keep mine** (theirs is kept as a copy)"

- **Neither choice discards anything.** The version that isn't chosen is saved next to the file as `My Money (conflict from <computer> <date>).astute`.
- **This should be rare.** It needs "Open anyway" past the lock warning, or an edit made just before the server dropped.

### Launch flow

Per-machine settings (Tauri `store`, never in the `.astute` file): last opened file path and its SMB source, recent files, window size and position.

- **The last file is reachable:** lock check, then open.
- **The last file isn't reachable:** the read-only fallback above.
- **No last file** (first run) → Welcome screen:
  - **Create a new file…** — Save dialog, default name `My Money.astute`.
  - **Open a file…**
  - **Import from an Astute Money backup (.json)…** — choose the JSON, choose where to save the new `.astute` file, import, open it.

### File menu (native)

New…, Open…, Open Recent, Save As… (writes a copy to a new location and switches to it), Show in Finder, Reconnect to Server, Close File. Standard shortcuts. Registering `.astute` so double-clicking opens the app is a nice-to-have (builder's call).

### Schema

A fresh schema with the domain tables only. Columns match the current app's latest migrations:

- `profile` (single row): date_of_birth, retirement_age (default 65), expected_return (default 7), withdrawal_rate (default 4), emergency_fund_months (default 6)
- `spending_plans`: name, monthly_income, gross_monthly_income, pre_tax_investments, is_current, fixed_costs_misc_percent (default 15)
- `spending_plan_items`: spending_plan_id (cascade), category, name, amount, sort_order
- `net_worth_accounts`: category, name, balance, sort_order, is_emergency_fund, minimum_payment, interest_rate
- `rich_life_vision_categories`: name, sort_order
- `rich_life_visions`: text, sort_order, rich_life_vision_category_id (set null)
- `expense_accounts`: name
- `expenses`: expense_account_id (cascade), merchant, amount, category (nullable), date, is_imported, reference_number; indexes as today
- `windfall_plan` (single row): savings_percent 30, investments_percent 50, guilt_free_percent 10, debt_percent 10
- `debt_scenarios`: name, strategy (default avalanche), extra_payment_cents, lump_sum_cents, lump_sum_month (default 1), sort_order
- `document_meta`: see "The document file"

Dropped: users, sessions, cache, jobs, failed_jobs, job_batches, the Laravel migrations table.

A **new file** is created with the singleton rows (profile, windfall_plan, document_meta) and the default **Emergency Fund** savings account. This matches today's seeded state. Invariants enforced in code as today: exactly one current spending plan when any plan exists (`SpendingPlan::ensureCurrentPlan`), and an emergency fund account always exists.

Schema migrations are ordered SQL steps keyed by `user_version`.

### JSON backup import (one-time move from the current app)

- Reads the current app's export format **after the Phase 0 fix** (see Build Order), and validates it with the same rules as `DataImporter::validate`.
- Only backups whose `meta.migration` equals the current app's latest migration are accepted. Anything else gets "Export again from the latest version of the old app". This is fine because there's a single user doing a one-time move.

### Feature inventory (parity checklist)

The builder reads each current page and service and ports behavior exactly. The Pest tests in `tests/Feature/**` are the behavioral spec.

- **Dashboard** (`resources/views/pages/⚡dashboard.blade.php`): summary cards; net worth summary; Emergency Fund card with click-to-edit months target and runway based on monthly fixed costs; Rich Life Vision (categories, CRUD, drag-sort); Windfall Plan card (`partials/windfall-plan.blade.php`); current plan summary.
- **Spending plans** (`spending-plans/*`): list with set-current / copy (`CopySpendingPlan`) / delete; create; edit with inline item CRUD, drag-sort, gross income, pre-tax investments, fixed-costs miscellaneous buffer %, per-category totals/percentages and ideal-range health (`SpendingCategory`).
- **Net worth** (`net-worth/*`): inline CRUD by category, totals (Assets + Investments + Savings − Debt via `AccountCategory::isDeducted`), emergency fund flag, debt fields (minimum payment, interest rate).
- **Expenses** (`expenses/*`): tabs per account plus Uncategorized; add/edit/delete; account management; CSV import via `CsvExpenseImporter` (column detection, deduplication by reference number, match review, select rows); auto-categorization from the most recent expense with the same merchant; bulk-categorize-same-merchant modal.
- **Debt payoff** (`debt-payoff/*`, `DebtPayoffCalculator`): persisted scenarios with sort order; avalanche/snowball with tiebreakers; extra monthly payment; lump sum at a given month; timeline and payoff order. Nav item appears only when debts exist. *Deferred on 2026-12-19: the new app has no Debt Payoff page yet (issue #23), and the Dashboard's Debt Free date was removed with it. The ported calculator is kept for the page.*
- **Settings**: the **Data** page becomes a **File** page: current file path and server, Reconnect, Show in Finder, Save As…, Import from backup. Privacy Policy page is kept as a static page.
- **Read-only mode** applies across every page: all create/edit/delete/sort/import controls are disabled while the banner is shown.
- **Dark only** *(my call)*: the Vault palette in `resources/css/app.css` is dark-only today. Choosing "Light" in Appearance only turns Flux's inputs, modals and dropdowns light on top of dark pages. The new app ships dark-only and drops the Appearance setting. A real light theme would be a redesign (non-goal).
- **Dropped:** Appearance setting, offline page, service worker (`public/sw.js`), PWA manifest/icons, `privacy`/`offline` routes as server routes.
- **Helpers:** `format_cents`, `sanitize_money_input` → TypeScript equivalents with the same outputs.

### CSV import parity (critical for deduplication)

When a bank CSV has no reference column, `CsvExpenseImporter::parse` builds a reference number as `hash('xxh128', $lineKey.'|'.$occurrence)` from the parsed row. The author's already-imported expenses carry these hashes. The TypeScript port must reproduce them **exactly**, or the first overlapping import after the move will duplicate transactions. That means:

- The same row splitting as PHP's `fgetcsv` (quoting, BOM, blank lines).
- The same normalized values that feed `$lineKey`, including dates parsed the way `Carbon::parse` reads the formats the author's banks actually use.
- The same xxh128 output (e.g. via a WASM xxhash library).

During the Expenses port, the builder asks the author for one or two real CSV exports from each bank they import from. These are kept **out of git**: a gitignored local folder, or a copy with amounts and merchants scrubbed. Golden tests run the PHP parser and the TypeScript parser on them and compare the reference numbers.

### Testing

- **Vitest** for all logic: calculators, plan math, enum health checks, CSV parsing and dedup, money helpers, JSON import validation, schema migrations, and the document model (write-back, baseline/change detection, pending-change resolution, lock staleness, read-only fallback state).
- The data-access layer and file operations sit behind small interfaces so tests run in Node (e.g. `better-sqlite3`, a temp directory standing in for the share), while the app uses the Tauri plugins.
- **Parity fixtures:** before the PHP app is removed, generate golden outputs from the PHP implementations (`DebtPayoffCalculator`, `SpendingPlan` math, `CsvExpenseImporter::parse` on sample CSVs) and assert the TypeScript ports produce identical results.
- **Manual checks on the real setup (both Macs, real SMB share):**
  - Turn off Wi-Fi mid-save.
  - Restart a Mac without mounting the share, then launch the app.
  - Open the file on both Macs.
  - Quit while offline with pending changes, then reopen when connected.
  - Leave one Mac idle with the app open and edit on the other.
- **CI:** replace the PHP lint/test workflows with Node (type-check, lint, Vitest) plus a Tauri build check.

### Release

- `tauri-action` on `v*` tags builds a **universal** macOS `.dmg` (Apple Silicon and Intel) and publishes a GitHub Release, replacing `.github/workflows/release.yml`. The Windows build is dropped.
- Auto-update via the Tauri updater plugin from GitHub Releases. This requires generating an updater signing key and adding it as a repo secret (the author does this once).
- The new app starts at **v2.0.0** *(my call)*. The author installs it manually; the old app's updater is not involved.
- **macOS code signing — decide on evidence** *(my call)*:
  - **Start unsigned**, as today.
  - **Check during Phase 2** whether macOS asks for network-volume access again after each update. Unsigned builds change identity every release, so macOS may treat each new version as a different app. If access is denied, the app can't reopen the last file.
  - **If macOS does ask again,** the author decides then whether to sign the app. Signing needs an Apple Developer account ($99/yr), repo secrets, and a notarization step in CI.

### Repo layout and switchover

- Work happens on a branch. `main` keeps the Laravel app, which can still get fixes until switchover.
- At switchover, the branch contains no Laravel/PHP code. `site/` and `docs/` stay.
- Update `CLAUDE.md`, `README.md`, and the marketing site's guide and download text (macOS only; the file on a server) to describe the new app.
- How the Tauri app coexists with the Laravel files *during* the branch is the builder's call (Laravel's `package.json` / `vite.config.js` conflict with a root-level Tauri app). The PHP sources stay readable on `main` for porting.

## Build order

0. **Fix the current app's export first (on `main`).** `DataExporter` / `DataImporter` currently omit `windfall_plan`, `debt_scenarios`, and `profile.emergency_fund_months`, so a backup silently loses them. Add them with tests. The author then exports their real data for the move.
1. **Scaffold:** Tauri + Svelte + TypeScript + Tailwind with the Vault theme, app shell and sidebar, CI.
2. **Document model (riskiest, done early):**
   - Schema and migrations, working copy, autosave write-back.
   - Lock file, change detection, pending-change resolution.
   - Read-only fallback and reconnect.
   - Launch flow, File menu, JSON import.
   - Run the manual checks on the real SMB share with both Macs, including the macOS permission check after an update.
3. **Port features** page by page: Net worth → Spending plans → Dashboard → Expenses (incl. CSV import) → Debt payoff (deferred, issue #23) → Settings. Port tests alongside each.
4. **Release:** updater, tag-based builds, switchover on the repo, docs and site updates. Designed in `docs/superpowers/specs/2026-12-19-release-and-updates-design.md` and built by `docs/superpowers/plans/2026-12-20-release-and-updates.md`.

## Left to the builder

- Routing (SvelteKit with static adapter vs. plain Svelte + a router).
- UI primitives to replace Flux (headless library vs. hand-rolled), keeping Vault styling.
- Query layer (raw SQL vs. a typed query builder).
- Debounce length, heartbeat interval, stale-lock threshold, idle timeout, poll interval.
- How to read a mounted volume's SMB source and trigger a remount.
- Whether to register the `.astute` file association.
- Exact copy for dialogs, banners and status text, consistent with the app's tone and "plan" terminology.
