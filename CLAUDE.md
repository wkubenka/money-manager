# Astute Money

A personal finance app based on Ramit Sethi's "I Will Teach You To Be Rich" methodology. Single-user macOS desktop app. The user's data lives in one `.astute` SQLite file, typically on an SMB share.

## Terminology

- **Never use "budget"** — always use **"plan"** (e.g., "Current Plan", not "Current Budget").

## Stack

Tauri 2 + SvelteKit (Svelte 5, adapter-static SPA) + TypeScript + Tailwind CSS 4 + Vitest. Dark-only "Vault" theme (`src/app.css`); fonts are `static/fonts/*.woff2`.

Bundle identifier `com.astutemoney.app`, product name `Astute Money`. macOS only.

## Commands

- Tests: `npm test` (`vitest run`)
- Type and Svelte check: `npm run check`
- Rust tests: `cargo test --manifest-path src-tauri/Cargo.toml`
- Run the app: `npm run tauri dev`

## Legacy Laravel app

The old Laravel/Livewire/NativePHP app is reference-only at the `v1.5.2` tag. Read it with `git show v1.5.2:<path>`. `main` is the new app.

## Releases

- Bump the version with `npm version X.Y.Z --no-git-tag-version`, which updates `package.json` and `package-lock.json`. Then edit `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, and let Cargo update `Cargo.lock`. The three versions must match.
- Commit, then `git tag vX.Y.Z && git push origin vX.Y.Z`.
- `.github/workflows/release.yml` checks the tag against the three versions, runs the tests, builds the universal app, checks `latest.json`, and publishes, with no step by hand.
- The repository secrets are `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- Local bundles: `npx tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'` builds without the signing key.
- A failed run may leave a draft release. Delete it, and the tag if needed, before re-running.

## Money

All monetary values are stored as **integer cents**. Convert dollars to cents on save and cents to dollars on display.

## Document model rules

- Never open the share path with SQLite. SQLite only opens a local working copy; the file on the share is only copied and atomically published.
- Features write only through the `DocumentSession`'s database. Pages and components take `session.pinnedDb()` once at init; it refuses any call made after another file opens or the file closes. `session.db` is the older per-call handle, still used by one read-only caller, the file settings page.
- Read-only mode raises `ReadOnlyError` on any write.
- Released `MIGRATIONS` steps are frozen. A step is released once it's merged to `main`. `migrate()` runs only the steps above a file's `user_version`, so an edit to a released step never reaches files already at that version. `src/lib/document/schemaSnapshots.test.ts` checks each step's statements, and what steps 1 to N build, against `src/lib/document/schema-snapshots/v<N>.sql`. A schema change is a new step: add it, write its snapshot with `WRITE_NEW_SCHEMA_SNAPSHOTS=1 npx vitest run src/lib/document/schemaSnapshots.test.ts` (it never overwrites an existing one), read and commit the snapshot, and update the file-format doc. To change a step that isn't released yet, delete its snapshot and write it again. Each step runs in one transaction with foreign keys on, so rebuilding a parent table the usual way (new table, copy, drop, rename) cascades its drop and deletes the child rows; `src/lib/document/upgrade.test.ts` checks that a version-1 file's rows survive every step. Try a draft step on a copy of a file, never on a real one: once the step changes, the file it migrated is at a version no build reproduces.
- `docs/astute-file-format.md` documents the `.astute` file for other programs. A schema change (a new step in `MIGRATIONS`) must update its new-file script, tables and Version history; `src/lib/document/fileFormat.test.ts` checks those, plus the quick reference's timings and limits, against the code. It doesn't check the prose: update the meanings, rules and the lock, save and open protocol by hand when they change.

## Directory map

- `src-tauri/src/{db.rs,files.rs,system.rs}` — Rust: one rusqlite connection to a local working copy; file stat/copy/atomic publish; computer name, SMB source, open smb://, reveal in Finder
- `src/lib/db/` — Db/DbDriver types, RustDbDriver
- `src/lib/files/` — FileStore, TauriFileStore
- `src/lib/settings/` — SettingsStore, PluginSettings
- `src/lib/document/` — schema/migrations, invariants, meta, lock file, working-copy record, naming, errors, and `session.ts` (DocumentSession: open, autosave write-back, locks, polling, read-only fallback, conflicts)
- `src/lib/updates/` — in-app updates: the update controller and its text, the Tauri updater adapter, and the banner
- `src/lib/backup/` — JSON backup import from the old app
- `src/lib/testing/` — Node test doubles (better-sqlite3 driver, node:fs file store, in-memory settings) and the session test harness
- `src/lib/app/` (bootstrap, menu, lifecycle, file actions, and `recurringRunner.ts`, which adds due recurring expenses on open and at the first use of a new day, never from a timer), `src/lib/shell/`, `src/lib/screens/`, `src/lib/ui/`, `src/lib/format/` (`money.ts`: money formatting and parsing, cents ↔ dollars, matching the old app)
- `src/lib/spending/` — spending categories, plan math, plan data access, plan/item form validation, and the plan page components
- `src/lib/windfall/` — the windfall split and its panel
- `src/lib/netWorth/` — Net Worth accounts (data access, form validation, net worth math, page data) and the account category card
- `src/lib/profile/` — the single-row profile (birthday, retirement age, return, withdrawal rate), retirement projection and form validation, and the retirement card and editor
- `src/lib/debt/` — the debt payoff calculator (snowball and avalanche), ported and checked against the old app; nothing uses it until the Debt Payoff page is built (issue #23)
- `src/lib/dashboard/` — the Dashboard's data access and view models, and its hero, Spending Plan, Critical Numbers and Recent Expenses cards
- `src/lib/expenses/` — expenses and accounts data access, lists and totals, form checks, page data and view text, and the page components (tabs, month summary card, first-account card, account header, add form, list, rows, the import modal and the other modals), and recurring expenses: due dates (`recurringSchedule.ts`), data access and adding what's due (`recurring.ts`), form and window
- `src/lib/expenses/csv/` — bank CSV splitting and parsing (Papa Parse), PHP-compatible amount, trim and date helpers, reference numbers (xxh128 via hash-wasm), review and import, reading the file (size check, UTF-8 decode, drag detection)
- `src/lib/visions/` — Rich Life Vision data access (visions and categories, reordering) and its category card and sortable list
- `src/lib/forms/` — shared form field validation (name length, required and optional amounts, `TOO_LARGE`)
- `src/lib/format/{phpMath,dates}.ts` — PHP-compatible `round`, `number_format` and decimal casts, and calendar-date helpers (age, month bounds and labels) matching the old app
- `src/routes/` — SvelteKit pages (Dashboard, Spending Plans, Net Worth, Expenses and Settings). The Debt Payoff page isn't built: it was deferred to issue #23
- `site/` — static marketing site
- `docs/astute-file-format.md` — the `.astute` file format, for anyone writing another program that reads or writes it
- `docs/superpowers/` — design specs and plans
- `scripts/parity/` — PHP scripts that generate golden outputs from the old app's formulas (run with PHP 8.3)

### Static Marketing Site

- Lives in `site/` — plain HTML + Tailwind CDN, hosted on S3/CloudFront
- Deploy: `S3_BUCKET=... CF_DISTRIBUTION_ID=... ./site/deploy.sh`

## Gotchas

- Icon-only buttons MUST have `aria-label` for accessibility.
