# Tauri Foundation and Document Model Implementation Plan (Phases 1–2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Laravel app on the `tauri-rewrite` branch with a Tauri 2 + SvelteKit app. The app creates, opens, autosaves and safely shares a `.astute` SQLite file on an SMB share. It handles the other Mac, an unreachable server and conflicts, and it can import the old app's JSON backup. Feature pages are placeholders; they're ported in the next plan.

**Architecture:** Rust owns the I/O: one `rusqlite` connection to a local working copy, plus file and system commands. TypeScript owns the rules: a `DocumentSession` drives open, autosave, write-back, locks, polling, read-only fallback and conflicts. It talks to small `DbDriver`, `FileStore` and `SettingsStore` interfaces. Those interfaces have Tauri implementations in the app and Node implementations (`better-sqlite3`, `node:fs`) in tests, so every rule is covered by Vitest.

**Tech Stack:** Tauri 2, Rust (rusqlite bundled, libc), SvelteKit 2 (adapter-static, SPA) with Svelte 5 runes, TypeScript (strict), Tailwind CSS v4, bits-ui (Dialog only), heroicons (raw SVGs), zod, Vitest, better-sqlite3 (dev).

**Spec:** `docs/superpowers/specs/2026-12-07-local-file-rewrite-design.md`. Read it first. Section names below refer to it.

## Global Constraints

- **Platform:** macOS only. Bundle identifier `com.astutemoney.app`, product name `Astute Money`. The main window is 1200×800 with a minimum of 900×600.
- **The share path is never opened with SQLite.** Every SQLite connection opens a file inside the working directory (`<appDataDir>/working`), except `inspect`, which only opens local temp copies.
- **File naming:** extension `.astute`, default file name `My Money.astute`.
  - Lock file: `<target>.lock`.
  - Temp file on the share: `.<file name>.tmp-<instanceId>` in the target's folder.
  - Conflict copy: `<stem> (conflict from <computer> <YYYY-MM-DD HHmm>).astute`.
- **File identity:** `APPLICATION_ID = 0x41535455` ("ASTU") and `SCHEMA_VERSION = 1`.
- **Default timings** (`DEFAULT_TIMINGS`): `debounceMs 1500`, `heartbeatMs 45_000`, `lockStaleMs 180_000`, `idleMs 900_000`, `pollMs 15_000`, `reconnectWaitMs 8_000`.
- **SQL conventions:** placeholders are positional `?` only, booleans are stored as `0`/`1`, and money is integer cents. `PRAGMA foreign_keys = ON` on every connection; the journal mode stays at the default (no WAL).
- **Wording:** all user-facing copy says "plan", never "budget". UI strings fixed by the spec are copied exactly from the Spec Copy table below.
- **Design:** dark-only Vault theme, ported from `main:resources/css/app.css`. Fonts are the marketing site's `site/fonts/*.woff2`.
- **Reading the old app:** the Laravel code is deleted from this branch in Task 1. Read it with `git show main:<path>`.
- **Commands:**
  - Tests: `npm test` (`vitest run`)
  - Type and Svelte check: `npm run check`
  - Rust tests: `cargo test --manifest-path src-tauri/Cargo.toml`
  - Running the app: `npm run tauri dev`

### Spec Copy (exact strings)

| Key | Text |
|---|---|
| lockWarning | `{file} is open on {computer} (last active {age}). Opening it here too can cause one Mac's changes to be lost.` Buttons: `Open anyway` / `Open read-only` / `Cancel` |
| conflict | `{file} was changed on {computer} while this Mac had unsaved changes.` Buttons: `Use theirs` (sub: `Your changes are kept as a copy`) / `Keep mine` (sub: `Theirs is kept as a copy`) |
| bannerUnreachable | `Can't reach {server}. Showing your data as of {savedAt}, read-only.` Button: `Reconnect`. Extra line when pending: `Includes changes from this Mac that haven't been saved to the server yet.` |
| bannerElsewhere | `Opened read-only because it's open on {computer}.` Button: `Open for editing` |
| unreachableScreen | `Can't reach {file} on {server}.` Buttons: `Reconnect` / `Open another file…` / `Create a new file…` |
| status | `Saved · last saved on {computer}, {age}` / `Saving…` / `Can't reach server` |
| notice | `Loaded changes from {computer}.` |
| quitPending | `Some changes haven't reached the server yet. They're kept on this Mac and will be saved the next time you open the file while connected.` |
| notAstute | `This isn't an Astute Money file.` |
| tooNew | `This file was saved by a newer version of Astute Money. Please update.` |
| oldBackup | `This backup is from an older version of Astute Money. Export again from the latest version of the old app.` |

`{server}` falls back to `the server` when no SMB source is known. `{age}` comes from `formatRelative` (Task 10).

## Review Focus

- **Paths with spaces, apostrophes or non-ASCII characters** (`/Volumes/Family Share/Our Money's Ünsere.astute`) must publish, lock and produce conflict copies correctly. Tests are in Task 2 (Rust publish) and Task 5 (naming).
- **Quitting right after an edit:** `close()` must wait for an in-flight write-back and still publish the latest change. The test is in Task 6.
- **The other Mac's clock running ahead** gives a heartbeat in the future. The lock counts as fresh, and its age shows as "just now" instead of a negative number. Tests are in Task 5 and Task 10.
- **Leftover `.tmp-*` files from a dropped connection** must be cleaned up when the file is opened, and never mistaken for the document. The test is in Task 6.
- **A truncated or non-SQLite target** (for example a half-copied file) must give the `not-astute` error, not a crash or an empty document. The test is in Task 6.

---

### Task 1: Replace Laravel with a Tauri + SvelteKit scaffold

**Files:**
- Delete: `app/ bootstrap/ config/ database/ public/ resources/ routes/ storage/ tests/ artisan composer.json composer.lock phpunit.xml pint.json boost.json vite.config.js package.json package-lock.json .env.example .mcp.json .claude/skills/ .github/workflows/lint.yml .github/workflows/tests.yml .github/workflows/release.yml`
- Create: `package.json`, `svelte.config.js`, `vite.config.ts`, `tsconfig.json`, `src/app.html`, `src/app.css`, `src/routes/+layout.ts`, `src/routes/+layout.svelte`, `src/routes/+page.svelte`, `src/smoke.test.ts`, `static/fonts/{dm-sans,fraunces}.woff2` (copied from `site/fonts/`), `src-tauri/**`, `.github/workflows/ci.yml`
- Modify: `.gitignore` (replace the Laravel entries with `node_modules`, `/build`, `/.svelte-kit`, `/src-tauri/target`, and keep the `/site/app*.css` and `/.claude/settings.local.json` lines), `CLAUDE.md` (rewrite)
- Keep: `site/`, `docs/`, `LICENSE`, `README.md`, `.editorconfig`, `.gitattributes`, `.superpowers/`

**Interfaces:**
- Produces: the npm scripts `dev`, `build`, `check`, `test` and `tauri`; Vitest set up with a `node` environment for `src/**/*.test.ts`; `src/app.css` containing the Vault `@theme` tokens and the `@font-face` rules for `DM Sans` and `Fraunces` from `/fonts/*.woff2`.

- [ ] **Step 1:** Scaffold the app in the scratchpad: `npm create tauri-app@latest astute -- --template svelte-ts --manager npm --identifier com.astutemoney.app -y`. Then copy its `src/`, `src-tauri/`, `static/`, `package.json`, `svelte.config.js`, `vite.config.ts` and `tsconfig.json` into the repo root, and delete the Laravel paths listed above.
- [ ] **Step 2:** Set the window config in `src-tauri/tauri.conf.json`: title `Astute Money`, 1200×800, min 900×600; `productName` `Astute Money`; `identifier` `com.astutemoney.app`; `version` `2.0.0`. Add `tailwindcss` and `@tailwindcss/vite`, `vitest`, `better-sqlite3` and `@types/better-sqlite3`, `zod`, `bits-ui` and `heroicons`. Write `src/app.css`: `@import 'tailwindcss'`, the two `@font-face` rules copied from `site/src/input.css`, and the `@theme` block (fonts, Vault palette, zinc overrides, accent variables, scrollbar, `.font-display`, `.eyebrow`) copied from `git show main:resources/css/app.css`. Drop the Flux import, the Google Fonts import, the `@source` lines and the `dark` variant. `<html class="dark">` and `<body class="min-h-screen bg-vault-bg text-vault-text font-sans">` go in `src/app.html`.
- [ ] **Step 3:** Add `src/smoke.test.ts` with `test('vitest runs', () => expect(1 + 1).toBe(2))`. Run `npm test` (expected: 1 passed), `npm run check` (expected: 0 errors) and `cargo test --manifest-path src-tauri/Cargo.toml` (expected: ok).
- [ ] **Step 4:** Add `.github/workflows/ci.yml`. On push and pull_request it runs on `macos-latest`: Node 22, Rust stable, `npm ci`, `npm run check`, `npm test`, then `cargo test --manifest-path src-tauri/Cargo.toml`.
- [ ] **Step 5:** Rewrite `CLAUDE.md` for the new stack. Keep:
  - the "never budget, always plan" rule and the money-in-cents rule
  - the stack and the commands above
  - the directory map from this plan's tasks
  - the document-model rules: never open the share path with SQLite; features write only through `session.db`; read-only mode raises `ReadOnlyError`
  - a note that the Laravel code is reference-only on `main`, read with `git show main:<path>`
  - the marketing-site section, unchanged
- [ ] **Step 6:** Run `npm run tauri dev` and confirm the window opens with the Vault background and the DM Sans font. Then commit with `git add -A && git commit -m "Replace Laravel app with Tauri + SvelteKit scaffold"`.

---

### Task 2: Rust commands for SQLite, files and system

**Files:**
- Create: `src-tauri/src/db.rs`, `src-tauri/src/files.rs`, `src-tauri/src/system.rs`
- Modify: `src-tauri/src/lib.rs` (register commands and plugins), `src-tauri/Cargo.toml`, `src-tauri/capabilities/default.json`

**Interfaces** (all commands return `Result<T, String>`; JSON uses camelCase via `#[serde(rename_all = "camelCase")]`):
- `db.rs`: state `Mutex<Option<rusqlite::Connection>>`.
  - `db_open(path: String, read_only: bool)` opens the connection and runs `PRAGMA foreign_keys = ON`.
  - `db_close()` closes the connection.
  - `db_select(sql: String, params: Vec<serde_json::Value>) -> Vec<serde_json::Map<String, Value>>`
  - `db_execute(sql, params) -> ExecResult { rows_affected: u64, last_insert_id: i64 }`
  - `db_transaction(statements: Vec<Statement { sql: String, params: Vec<Value> }>)` runs the statements in one transaction and rolls back on any error.
  - `db_vacuum_into(path: String)`
  - `db_inspect(path: String) -> DocumentInfo { application_id: i64, user_version: i64, meta: Option<DocumentMeta { save_counter: i64, last_saved_by: Option<String>, last_saved_at: Option<String> }> }` uses its own read-only connection. It returns an error when the file isn't SQLite, and `meta: None` when there's no `document_meta` table.
  - **Parameter mapping:** JSON null → Null; integer number → Integer; other number → Real; string → Text; bool → Integer 0/1.
  - **Row mapping:** the reverse; blobs map to null.
- `files.rs`:
  - `fs_stat(path) -> Option<FileStat { mtime_ms: f64, size: u64 }>` returns `None` when the file is missing or unreadable.
  - `fs_copy(src, dst)` overwrites `dst` and fsyncs it.
  - `fs_publish(snapshot, target, instance_id) -> FileStat` copies the snapshot to `<target dir>/.<target file name>.tmp-<instance_id>`, fsyncs, renames it over the target, and returns the target's stat.
  - `fs_read_text(path) -> Option<String>`
  - `fs_write_text(path, text)`
  - `fs_remove(path)` succeeds if the file is missing.
  - `fs_cleanup_temps(target, older_than_ms: u64)` removes siblings named `.<target file name>.tmp-*` whose modification time is older than the threshold.
  - `fs_ensure_dir(path)`
- `system.rs`:
  - `sys_computer_name() -> String` uses `scutil --get ComputerName` and falls back to the hostname.
  - `sys_working_dir() -> String` returns `<app_data_dir>/working`, creating it.
  - `sys_volume_smb_source(path) -> Option<String>` uses `libc::statfs`: when `f_fstypename == "smbfs"` it returns `smb_url_from_mount_source(f_mntfromname)`.
  - `pub fn smb_url_from_mount_source(src: &str) -> Option<String>` turns `//user@host/Share` or `//host/Share` into `smb://host/Share`, and returns `None` otherwise.
  - `sys_open_smb(url)` rejects any URL that doesn't start with `smb://`, then runs `open <url>`.
  - `sys_reveal(path)` runs `open -R <path>`.
- **Plugins registered in `lib.rs`:** `tauri-plugin-single-instance` (focuses the existing window), `dialog`, `store`, `window-state` and `process`.
- **Capabilities** (`default.json`): `core:default`, `core:window:allow-destroy`, `core:menu:default`, `dialog:default`, `store:default`, `window-state:default`, `process:allow-exit`.

- [ ] **Step 1: Write the failing Rust tests** (`#[cfg(test)]` in each file, using `tempfile`):
  - `db.rs`: `select_maps_types` (an insert with int, real, text and null round-trips to JSON); `transaction_rolls_back_on_error` (a second statement that violates a constraint leaves 0 rows); `inspect_reads_ids_and_meta`; `inspect_rejects_non_sqlite` (a text file returns `Err`).
  - `files.rs`: `publish_replaces_target_and_leaves_no_temp` (in a folder named `Family Share` with target `Our Money's Ünsere.astute`); `stat_missing_is_none`; `cleanup_removes_only_old_temps`.
  - `system.rs`: `smb_url_from_mount_source("//user@nas.local/Finance") == Some("smb://nas.local/Finance")`; `"//nas.local/Finance"` gives the same; `"/dev/disk3s1"` gives `None`.
- [ ] **Step 2:** Run `cargo test --manifest-path src-tauri/Cargo.toml`. Expected: FAIL (the functions are missing).
- [ ] **Step 3:** Implement the commands with the signatures above, using rusqlite (`features = ["bundled"]`), serde, serde_json, libc and tempfile (dev). Register them in `lib.rs`. Keep the command logic in plain functions that the `#[tauri::command]` wrappers call, so the tests don't need a Tauri runtime.
- [ ] **Step 4:** Run `cargo test --manifest-path src-tauri/Cargo.toml`. Expected: all PASS.
- [ ] **Step 5:** Commit with `git add src-tauri && git commit -m "Add Rust SQLite, file and system commands"`.

---

### Task 3: TypeScript interfaces, Tauri adapters and Node test doubles

**Files:**
- Create: `src/lib/db/types.ts`, `src/lib/db/rustDriver.ts`, `src/lib/files/types.ts`, `src/lib/files/tauriFileStore.ts`, `src/lib/settings/types.ts`, `src/lib/settings/pluginSettings.ts`, `src/lib/testing/nodeDriver.ts`, `src/lib/testing/nodeFileStore.ts`, `src/lib/testing/memorySettings.ts`
- Test: `src/lib/testing/nodeDriver.test.ts`, `src/lib/testing/nodeFileStore.test.ts`

**Interfaces:**
- Consumes: the Task 2 commands (via `invoke` from `@tauri-apps/api/core`).
- Produces:

```ts
// db/types.ts
export type SqlValue = string | number | null;
export interface Statement { sql: string; params?: SqlValue[] }
export interface ExecResult { rowsAffected: number; lastInsertId: number }
export interface DocumentMeta { saveCounter: number; lastSavedBy: string | null; lastSavedAt: string | null }
export interface DocumentInfo { applicationId: number; userVersion: number; meta: DocumentMeta | null }
export interface Db {
  select<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  execute(sql: string, params?: SqlValue[]): Promise<ExecResult>;
  transaction(statements: Statement[]): Promise<void>;
}
export interface DbDriver extends Db {
  open(path: string, opts: { readOnly: boolean }): Promise<void>;
  close(): Promise<void>;
  vacuumInto(path: string): Promise<void>;
  inspect(path: string): Promise<DocumentInfo>;
}
// files/types.ts
export interface FileStat { mtimeMs: number; size: number }
export interface FileStore {
  stat(path: string): Promise<FileStat | null>;
  copy(src: string, dst: string): Promise<void>;
  publish(snapshot: string, target: string, instanceId: string): Promise<FileStat>;
  readText(path: string): Promise<string | null>;
  writeText(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
  cleanupTemps(target: string, olderThanMs: number): Promise<void>;
  ensureDir(path: string): Promise<void>;
  volumeSmbSource(path: string): Promise<string | null>;
  openSmb(url: string): Promise<void>;
}
// settings/types.ts
export interface SettingsStore { get<T>(key: string): Promise<T | undefined>; set(key: string, value: unknown): Promise<void> }
```

- **Test doubles:**
  - `NodeDbDriver implements DbDriver` uses better-sqlite3. It has the same semantics as Rust: `foreign_keys = ON`, read-only open, `inspect` on a separate connection that throws for non-SQLite files, and an `openedPaths: string[]` log.
  - `NodeFileStore(opts: { shareRoot: string; smbSource?: string | null })` uses `node:fs`. Every operation on a path under `shareRoot` fails, or `stat` returns `null`, while `setReachable(false)`. It also has `onOpenSmb?: (url) => void` and a `publishCount` counter.
  - `MemorySettings implements SettingsStore`.

- [ ] **Step 1: Write the failing tests:**
  - `nodeDriver.test.ts`: `select returns rows as objects`; `execute returns lastInsertId`; `transaction rolls back when a statement fails`; `read-only open rejects writes`; `vacuumInto writes a standalone copy` (inspect on the copy works and its rows match); `inspect throws for a non-SQLite file`.
  - `nodeFileStore.test.ts`: `publish replaces the target and leaves no temp file`; `stat returns null while unreachable`; `publish rejects while unreachable`; `cleanupTemps removes only temps older than the threshold`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement the interfaces, `RustDbDriver` and `TauriFileStore` (thin `invoke` wrappers with the Task 2 names), `PluginSettings` (`@tauri-apps/plugin-store`, file `settings.json`) and the three test doubles.
- [ ] **Step 4:** Run `npm test` and `npm run check`. Expected: PASS and 0 errors.
- [ ] **Step 5:** Commit with `git commit -m "Add data, file and settings interfaces with Tauri and Node implementations"`.

---

### Task 4: Schema, migrations and invariants

**Files:**
- Create: `src/lib/document/schema.ts`, `src/lib/document/invariants.ts`, `src/lib/document/meta.ts`
- Test: `src/lib/document/schema.test.ts`, `src/lib/document/invariants.test.ts`

**Interfaces:**
- Produces:
  - `export const APPLICATION_ID = 0x41535455; export const SCHEMA_VERSION = 1;`
  - `migrate(db: Db): Promise<void>`: reads `PRAGMA user_version` and applies each missing step from `MIGRATIONS: Statement[][]` (index 0 = version 1) in a transaction. It then sets `application_id` and `user_version`.
  - `applyInvariants(db: Db): Promise<void>`: `ensureEmergencyFund` then `ensureCurrentPlan`.
  - `readMeta(db: Db): Promise<DocumentMeta>`
  - `stampMeta(db: Db, computer: string, nowIso: string): Promise<void>`: increments `save_counter` and sets `last_saved_by` and `last_saved_at`.
- **Version 1 DDL:**
  - **Tables:** the tables in the spec's Schema section. Each has `id INTEGER PRIMARY KEY AUTOINCREMENT`, plus `created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP` and `updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP`, except `document_meta`.
  - **Column types:** integers for cents, percents, flags and sort orders; `REAL` for `expected_return`, `withdrawal_rate` and `interest_rate`; `TEXT` for names, categories, strategy and dates.
  - **Column constraints and defaults:** taken from `git show main:database/migrations/*` as listed in the spec.
  - **Indexes and foreign keys:** foreign keys as in the spec (`ON DELETE CASCADE` for items and expenses, `ON DELETE SET NULL` for visions). Indexes on `spending_plan_items(spending_plan_id)`, `expenses(expense_account_id)` and `expenses(expense_account_id, reference_number)`.
  - **`document_meta`:** `(id INTEGER PRIMARY KEY CHECK (id = 1), save_counter INTEGER NOT NULL DEFAULT 0, last_saved_by TEXT, last_saved_at TEXT)`.
  - **Seed rows:** version 1 inserts one row each into `profile`, `windfall_plan` and `document_meta` using the defaults. The Emergency Fund comes from `applyInvariants`, not the migration.
- **Emergency fund default:** `category 'savings', name 'Emergency Fund', balance 0, sort_order 0, is_emergency_fund 1`.
- **`ensureCurrentPlan`:** when plans exist and none has `is_current = 1`, it sets `is_current = 1` on the plan with the lowest `id`.

- [ ] **Step 1: Write the failing tests** (on `NodeDbDriver` over a temp file):
  - `migrate sets application id and schema version` (via `inspect`)
  - `migrate seeds singleton rows with defaults` (profile 65/7/4/6, windfall 30/50/10/10, document_meta counter 0)
  - `migrate twice leaves one row per singleton`
  - `deleting a plan cascades to its items`
  - `deleting a vision category sets visions' category to null`
  - `applyInvariants adds the default emergency fund when missing`
  - `applyInvariants does not add a second emergency fund`
  - `applyInvariants marks the lowest-id plan current when none is`
  - `applyInvariants keeps an existing current plan`
  - `stampMeta increments the counter and records computer and time`
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement the three modules as specified.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit with `git commit -m "Add document schema, migrations and invariants"`.

---

### Task 5: Lock file, working-copy record and naming helpers

**Files:**
- Create: `src/lib/document/lock.ts`, `src/lib/document/workingCopy.ts`, `src/lib/document/naming.ts`, `src/lib/document/errors.ts`, `src/lib/app/recentFiles.ts`
- Test: `src/lib/document/lock.test.ts`, `src/lib/document/workingCopy.test.ts`, `src/lib/document/naming.test.ts`, `src/lib/app/recentFiles.test.ts`

**Interfaces:**
- `lock.ts`:
  - `interface LockInfo { computer: string; instanceId: string; heartbeatAt: number }`
  - `lockPathFor(target: string): string`
  - `readLock(files, target): Promise<LockInfo | null>` returns `null` when the lock is missing or its JSON is invalid.
  - `writeLock(files, target, lock): Promise<void>`
  - `removeLock(files, target): Promise<void>`
  - `isForeignFreshLock(lock: LockInfo | null, instanceId: string, now: number, staleMs: number): boolean` is true when the lock exists, belongs to another instance, and `now - heartbeatAt < staleMs`. A heartbeat in the future counts as fresh.
- `workingCopy.ts`:
  - `interface Baseline { mtimeMs: number; size: number }`
  - `interface WorkingCopyRecord { targetPath: string; baseline: Baseline | null; pending: boolean; smbSource: string | null }`
  - `workingIdFor(target: string): Promise<string>` returns the first 16 hex characters of the SHA-256 of the path (`crypto.subtle`).
  - `pathsFor(workingDir: string, id: string): { db: string; record: string; snapshot: string; theirs: string }` gives `<id>.astute`, `<id>.json`, `<id>.snapshot.astute` and `<id>.theirs.astute`.
  - `loadRecord(files, recordPath): Promise<WorkingCopyRecord | null>`
  - `saveRecord(files, recordPath, record): Promise<void>`
  - `isChanged(stat: FileStat, baseline: Baseline | null): boolean`: a `null` baseline counts as not changed.
- `naming.ts`:
  - `fileLabel(target: string): string` returns the base name.
  - `serverLabel(smbSource: string | null): string | null` returns the host.
  - `conflictCopyPath(target: string, computer: string, at: Date): string`: `/` and `:` in the computer name become `-`, and `at` is local time.
- `recentFiles.ts`: `addRecent(list: string[], path: string, max = 10): string[]` puts the path first, removes duplicates and caps the list at `max`.
- `errors.ts`:
  - `class DocumentError extends Error { code: 'not-astute' | 'too-new' | 'save-failed' }`, with messages from Spec Copy.
  - `class ReadOnlyError extends Error`, with the message `This file is read-only right now.`

- [ ] **Step 1: Write the failing tests:**
  - `lockPathFor('/Volumes/Share/My Money.astute')` is `'/Volumes/Share/My Money.astute.lock'`.
  - `isForeignFreshLock`:
    - Own instance → false.
    - Another instance, 2 min old → true.
    - Another instance, 4 min old → false.
    - Another instance, heartbeat 1 min in the future → true.
    - `null` → false.
  - `readLock returns null for invalid JSON`.
  - `workingIdFor is stable and differs for different paths`.
  - `isChanged`:
    - Equal → false.
    - mtime differs → true.
    - size differs → true.
    - null baseline → false.
  - `conflictCopyPath('/Volumes/Family Share/Our Money\'s.astute', 'Mac: Pro', new Date(2026, 11, 7, 14, 32))` is `"/Volumes/Family Share/Our Money's (conflict from Mac- Pro 2026-12-07 1432).astute"`.
  - `serverLabel('smb://nas.local/Finance')` is `'nas.local'`, and `serverLabel(null)` is `null`.
  - `addRecent`: puts the newest first, removes duplicates and caps at 10.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement as specified.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit with `git commit -m "Add lock file, working-copy record and naming helpers"`.

---

### Task 6: DocumentSession — create, open, autosave, write-back, close

**Files:**
- Create: `src/lib/document/session.ts`, `src/lib/testing/harness.ts`
- Test: `src/lib/document/session.core.test.ts`

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces:

```ts
export const DEFAULT_TIMINGS = { debounceMs: 1500, heartbeatMs: 45_000, lockStaleMs: 180_000, idleMs: 900_000, pollMs: 15_000, reconnectWaitMs: 8_000 };
export type SaveState = 'saved' | 'pending' | 'saving' | 'offline';
export type SessionView =
  | { kind: 'starting' }
  | { kind: 'none'; error: string | null }
  | { kind: 'unreachable'; targetPath: string; server: string | null }
  | { kind: 'lockWarning'; targetPath: string; lock: LockInfo }
  | { kind: 'conflict'; targetPath: string; otherComputer: string | null; otherSavedAt: string | null }
  | { kind: 'open'; targetPath: string; mode: 'editable' | 'readOnly'; readOnlyReason: 'unreachable' | 'openElsewhere' | null;
      saveState: SaveState; meta: DocumentMeta; hasPendingChanges: boolean; server: string | null; notice: string | null; version: number };
export interface SessionDeps {
  driver: DbDriver; files: FileStore; settings: SettingsStore;
  workingDir: string; instanceId: string; computerName: string;
  now?: () => number; timings?: Partial<typeof DEFAULT_TIMINGS>;
}
export class DocumentSession {
  readonly view: Readable<SessionView>;          // svelte/store
  readonly db: Db;                               // guarded: see below
  constructor(deps: SessionDeps);
  start(): Promise<void>;                        // settings 'lastFile' → openFile, else view none
  createFile(target: string): Promise<void>;
  openFile(target: string, opts?: { ignoreLock?: boolean; readOnly?: boolean }): Promise<void>;
  flush(): Promise<void>;
  close(): Promise<{ unsavedChanges: boolean }>;
  // added in Tasks 7–9: checkForChanges, noteActivity, cancelLockWarning, reconnect, resolveConflict, saveAs, importBackupTo, dismissNotice
}
```

- **Settings keys:** `lastFile: string | null` and `recentFiles: string[]` (maintained with `addRecent` from Task 5).
- **Serialization:** every public async method and every timer callback runs through one internal promise queue, so operations never overlap.
- **Guarded `db`:**
  - `select` passes straight through.
  - `execute` and `transaction` throw `ReadOnlyError` unless the view is open and editable. Otherwise they await the driver, counting in-flight writes, and then call `markDirty()`.
  - `markDirty()` increments `changeSeq`, sets the pending flag (persisting the record the first time it becomes pending) and restarts the debounce timer.
- **`openFile` when the target is reachable and nothing is pending:**
  1. Clean up temps older than 5 minutes.
  2. Check the lock (Task 7).
  3. Copy the target into the working copy. If the target's stat differs before and after the copy, retry, up to 3 tries.
  4. `inspect` the working copy. A wrong `application_id`, or any inspect failure, throws `DocumentError('not-astute')`. A `user_version` greater than `SCHEMA_VERSION` throws `DocumentError('too-new')`.
  5. Open the working copy, `migrate`, then `applyInvariants`. If either wrote anything, mark the document dirty.
  6. Set the baseline to the stat, save the record with `smbSource` from `volumeSmbSource`, write the lock, start the heartbeat and poll timers, and update the settings.
  7. Set the view to open and editable.
- **`createFile`:**
  1. Fresh working copy.
  2. `migrate` then `applyInvariants`.
  3. Baseline `null`, pending.
  4. Write back immediately.
  5. Lock, settings, then view open.
- **Write-back (debounce fired, or `flush`):**
  1. Stat the target.
     - `null` → offline (Task 8).
     - `isChanged` → view `conflict`, with `otherComputer` and `otherSavedAt` from `inspect` of a local copy of the target (`paths.theirs`).
  2. Capture `seq = changeSeq`.
  3. `stampMeta`, remove the old snapshot, `vacuumInto(snapshot)`, then `publish`. A publish error goes offline.
  4. Baseline = the publish result; pending = `changeSeq !== seq`.
  5. Save the record and update the view's `meta` and `saveState`.
- **`close`:**
  1. Stop the timers.
  2. Flush.
  3. Remove our lock (errors ignored).
  4. Close the driver.
  5. Return `{ unsavedChanges: pending }`.
- **`harness.ts`:** `makeHarness(opts?)` returns `{ session, driver, files, settings, shareRoot, workingDir, target, otherMac }`, where the target is `<shareRoot>/My Money.astute` and the computer name is `This Mac`. `otherMac` is `{ edit(sql: string): Promise<void>; holdLock(heartbeatAt?: number): Promise<void> }`. It edits the target the way another Mac would: copy to a temp file, open with better-sqlite3, run the SQL, `stampMeta` as `Other Mac`, then `publish`.

- [ ] **Step 1: Write the failing tests** (Vitest fake timers, flushing the queue after each timer advance):
  - `createFile writes a valid Astute file to the target`: `inspect(target)` gives `APPLICATION_ID` and `SCHEMA_VERSION`, and the target has one Emergency Fund.
  - `openFile never opens the share path with SQLite`: every `driver.openedPaths` entry starts with `workingDir`.
  - `a change is written back after the debounce`:
    - After 1499 ms, the target lacks the row.
    - After 1500 ms, the target has it.
    - `saveState` is `'saved'`.
    - `meta.lastSavedBy` is `'This Mac'`.
  - `several quick changes are written back once`: `files.publishCount` goes up by 1.
  - `a change made during a write-back triggers a second write-back`
  - `opening a non-SQLite file fails with not-astute`
  - `opening a truncated Astute file fails with not-astute`: the first 100 bytes of a real file.
  - `opening a file with a newer schema fails with too-new`
  - `opening cleans up stale temp files`: a `.My Money.astute.tmp-old` file aged 10 minutes is removed, and the document opens normally.
  - `write-back reports a conflict when the target changed underneath`: `otherMac.edit`, then a local insert, then advance. The view is `conflict` with `otherComputer` `'Other Mac'`, and the target still has the other Mac's row.
  - `close flushes pending changes and removes the lock`
  - `close during a write-back waits for it and publishes the latest change`
  - `openFile records lastFile and recentFiles`
  - `start with no lastFile shows none`
- [ ] **Step 2:** Run `npm test -- session.core`. Expected: FAIL.
- [ ] **Step 3:** Implement `DocumentSession` (core paths) and the harness as specified.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit with `git commit -m "Add DocumentSession with autosave write-back"`.

---

### Task 7: DocumentSession — the other Mac (lock warning, heartbeat, watching, idle)

**Files:**
- Modify: `src/lib/document/session.ts`
- Test: `src/lib/document/session.otherMac.test.ts`

**Interfaces:**
- Adds to `DocumentSession`: `checkForChanges(): Promise<void>`, `noteActivity(): void`, `cancelLockWarning(): void` and `dismissNotice(): void`.
- **Lock check on open:** if `isForeignFreshLock`, set the view to `lockWarning` and stop. `opts.ignoreLock` skips the check. `opts.readOnly` opens a fresh copy read-only with no lock, `readOnlyReason: 'openElsewhere'`.
- **Heartbeat:** while editable, the lock is held and not idle, write the lock with `heartbeatAt = now()` every `heartbeatMs`. Never overwrite a fresh lock belonging to another instance.
- **`checkForChanges`** (also run on every poll tick) when editable and the lock is held:
  - **No pending changes and no in-flight writes:** stat the target. If it changed, reload: close, copy in, open, new baseline, `version + 1`, and `notice = "Loaded changes from {meta.lastSavedBy}."` when `lastSavedBy !== computerName`.
  - **Pending changes and the target changed:** conflict.
  - **`readOnly` with `openElsewhere`:** if the target changed, reload read-only.
- **Idle** (checked on poll): when editable and `now - lastActivity >= idleMs`, flush, remove the lock, stop the heartbeat and set `idleReleased`.
- **`noteActivity`:** sets `lastActivity`. If `idleReleased`, it enqueues a resume:
  1. Stat the target (`null` → offline).
  2. If there's a foreign fresh lock → `lockWarning`.
  3. If the target changed → reload.
  4. Write the lock and restart the heartbeat.
- **Guarded writes after idle:** the guarded `execute` awaits any pending resume first. If the resume ended anywhere other than editable, it throws `ReadOnlyError`.

- [ ] **Step 1: Write the failing tests:**
  - `opening shows a lock warning when another Mac holds a fresh lock`
  - `a stale lock is ignored and replaced with ours`
  - `open anyway takes the file despite the lock`
  - `open read-only leaves the other Mac's lock alone and rejects writes with ReadOnlyError`
  - `cancelLockWarning returns to none`
  - `heartbeat refreshes our lock`
  - `heartbeat does not overwrite another Mac's fresh lock`
  - `an external change with nothing pending reloads and shows a notice`: the notice is `Loaded changes from Other Mac.`, `version` went up, and a select sees the other Mac's row.
  - `polling picks up external changes without focus`
  - `read-only (open elsewhere) reloads when the other Mac saves`
  - `idle flushes and releases the lock`
  - `activity after idle reloads external changes and retakes the lock`
  - `activity after idle shows a lock warning if the other Mac now holds the file`
  - `a write after idle waits for the resume`
- [ ] **Step 2:** Run `npm test -- session.otherMac`. Expected: FAIL.
- [ ] **Step 3:** Implement as specified.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit with `git commit -m "Handle the other Mac: lock warning, heartbeat, watching and idle release"`.

---

### Task 8: DocumentSession — unreachable server, pending changes, conflicts, Save As

**Files:**
- Modify: `src/lib/document/session.ts`
- Test: `src/lib/document/session.offline.test.ts`

**Interfaces:**
- Adds `reconnect(): Promise<void>`, `resolveConflict(choice: 'theirs' | 'mine'): Promise<void>` and `saveAs(target: string): Promise<void>`.
- **`openFile` when the target's stat is `null`:**
  1. If the record has an `smbSource`, call `openSmb` and poll `stat` every 500 ms for up to `reconnectWaitMs`. If the target appears, continue the normal open.
  2. Otherwise, if the working copy exists, open it read-only (`readOnlyReason: 'unreachable'`, `saveState: 'offline'` when pending, else `'saved'`, `hasPendingChanges` from the record).
  3. Otherwise set the view to `unreachable`, with `server = serverLabel(record?.smbSource)`.
- **Mid-session offline:** when a write-back finds no target or `publish` throws, switch to read-only `'unreachable'` with `saveState: 'offline'` and keep the document pending. Each poll tick while unreachable stats the target, and when it's back calls `openFile(target)`.
- **`openFile` with `record.pending` and an existing working copy:**
  - If the target matches the baseline, open the working copy editable and write back immediately.
  - Otherwise, set the view to `conflict`.
- **`reconnect`:** `openSmb(smbSource)` if known, then `openFile(target)`.
- **`resolveConflict('theirs')`:** close the driver if it's open, then `files.copy(paths.db, conflictCopyPath(target, computerName, now))`. Copy the target in, open it, set the baseline, set pending false, then editable.
- **`resolveConflict('mine')`:** `files.copy(target, conflictCopyPath(target, otherComputer ?? 'another Mac', now))`. Open the working copy if it isn't open, reset the baseline to the target's current stat, write back, then editable.
- **`saveAs`:**
  1. Flush. If anything is still pending, throw `DocumentError('save-failed')`.
  2. `vacuumInto(snapshot)` and `publish` to the new target.
  3. Remove the old lock and copy the working copy to the new target's working path.
  4. Open it, save a record (baseline = the publish stat, plus `smbSource`), lock it, and update the settings.
  5. Editable.

- [ ] **Step 1: Write the failing tests:**
  - `unreachable at launch with a working copy opens read-only`: selects work, and `execute` throws `ReadOnlyError`.
  - `unreachable at launch tries the recorded SMB share`: `files.onOpenSmb` gets `'smb://nas.local/Finance'` and makes the share reachable, and the document opens editable.
  - `unreachable at launch with no working copy shows the unreachable screen`: `server` is `'nas.local'`.
  - `losing the server during a write-back keeps changes and goes read-only`: `saveState 'offline'`, `hasPendingChanges true`, and the working copy has the row.
  - `pending changes are written back when the server returns`
  - `pending changes that clash with the server's version show the conflict on reconnect`
  - `quitting offline with pending changes reports them and saves them on the next connected open`
  - `resolveConflict theirs keeps mine as a conflict copy`: the file `My Money (conflict from This Mac 2026-12-07 1432).astute` exists in `shareRoot` and holds our row, while the working copy holds theirs.
  - `resolveConflict mine keeps theirs as a conflict copy and publishes mine`
  - `saveAs writes the new file, switches to it and moves the lock`
- [ ] **Step 2:** Run `npm test -- session.offline`. Expected: FAIL.
- [ ] **Step 3:** Implement as specified.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit with `git commit -m "Add read-only fallback, reconnect, conflict resolution and Save As"`.

---

### Task 9: JSON backup import

**Files:**
- Create: `src/lib/backup/schema.ts`, `src/lib/backup/importBackup.ts`, `src/lib/backup/fixtures/backup-v2.json`
- Modify: `src/lib/document/session.ts` (adds `importBackupTo`)
- Test: `src/lib/backup/backup.test.ts`

**Interfaces:**
- Consumes: the format-2 export from the export-completeness plan (`docs/superpowers/plans/2026-12-07-export-completeness.md`, Task 1 Interfaces).
- Produces:
  - `BackupSchema` (zod) and `type Backup`.
  - `validateBackup(data: unknown): { ok: true; backup: Backup } | { ok: false; errors: string[] }`.
    - Rules: mirror `git show main:app/Services/DataImporter.php` `validate()`, plus the format-2 additions.
    - Required: `meta.app === 'Astute Money'`, `meta.format === 2`, and `meta.migration === '2026_05_09_151103_add_emergency_fund_months_to_profiles_table'`.
    - A wrong format or migration gives exactly the `oldBackup` copy as the only error.
    - For format 2, `windfall_plan` (a full object with all four percents), `debt_scenarios` (an array, possibly empty) and `profile.emergency_fund_months` are **required**, not optional as in the PHP rules. The old app always exports them in format 2.
    - `profile.expected_return`, `profile.withdrawal_rate` and `net_worth_accounts.*.interest_rate` accept a number or a numeric string. The old app exports Laravel `decimal` casts as strings such as `"8.0"` or `"19.99"`. Store them as REAL.
  - `importBackup(db: Db, backup: Backup): Promise<void>`. It expects a migrated, empty document, and then:
    - Updates the singleton `profile` and `windfall_plan` rows.
    - Inserts plans with their items, accounts, vision categories, visions (linking `category_name` to the new id), expense accounts with their expenses, and debt scenarios.
    - Stores booleans as 0/1.
    - Finally calls `applyInvariants`.
  - `DocumentSession.importBackupTo(target: string, backup: Backup): Promise<void>` works like `createFile`, but runs `importBackup` in place of the bare `applyInvariants`.
- **`backup-v2.json`:** the PHP test helper `buildValidBackupData()` (`git show main:tests/Feature/Settings/DataExportImportTest.php`), with:
  - `meta.format: 2` and the migration above
  - `profile.emergency_fund_months: 9`
  - `windfall_plan` 20/50/20/10
  - two debt scenarios (`Baseline` avalanche at sort 0; `Aggressive` snowball, 50000 extra, 200000 lump sum at month 3, sort 1)
  - a second spending plan `Old Plan` with `is_current: false`

- [ ] **Step 1: Write the failing tests:**
  - `accepts the format 2 fixture`
  - `rejects an old-format backup with the oldBackup message`: `meta.format` removed.
  - `rejects an unknown spending category`
  - `rejects a debt scenario with an unknown strategy`
  - `rejects a format 2 backup missing windfall_plan`
  - `accepts expected_return given as the string "8.0" and stores 8`
  - `imports every section`. Asserts:
    - 2 plans, `Imported Plan` current with the `Mortgage` item at 200000.
    - The Emergency Fund at 1000000 with `is_emergency_fund 1`.
    - The vision `Be generous` linked to category `Generosity`.
    - The `Chase` account with `Costco` at 15000, category `guilt_free`.
    - Windfall 20/50/20/10.
    - Scenarios in order `['Baseline', 'Aggressive']`.
    - Profile: `retirement_age 60`, `expected_return 8`, `emergency_fund_months 9`.
  - `adds the default emergency fund when the backup has none`
  - `marks the lowest-id plan current when none is`
  - `importBackupTo creates the file on the share and opens it editable`
- [ ] **Step 2:** Run `npm test -- backup`. Expected: FAIL.
- [ ] **Step 3:** Implement as specified.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit with `git commit -m "Import format-2 JSON backups from the old app"`.

---

### Task 10: App shell — theme, sidebar, status, banner and placeholder pages

**Files:**
- Create:
  - `src/lib/format/relativeTime.ts`, `src/lib/shell/statusText.ts`
  - `src/lib/ui/Icon.svelte`, `src/lib/ui/Button.svelte`, `src/lib/ui/PageHeading.svelte`
  - `src/lib/shell/Sidebar.svelte`, `src/lib/shell/StatusIndicator.svelte`, `src/lib/shell/ReadOnlyBanner.svelte`, `src/lib/shell/Notice.svelte`
  - `src/lib/app/sessionContext.ts`, `src/lib/app/bootstrap.ts`
  - `src/routes/spending-plans/+page.svelte`, `src/routes/net-worth/+page.svelte`, `src/routes/expenses/+page.svelte`, `src/routes/debt-payoff/+page.svelte`, `src/routes/settings/privacy/+page.svelte`
- Modify: `src/routes/+page.svelte`, `src/routes/+layout.svelte`
- Test: `src/lib/format/relativeTime.test.ts`, `src/lib/shell/statusText.test.ts`

**Interfaces:**
- `formatRelative(iso: string | null, now: number): string`:
  - `null` → `never`
  - future or under 60 s → `just now`
  - under 60 min → `{n} min ago`
  - under 24 h → `{n} hr ago`
  - otherwise the local date as `Dec 7`, or `Dec 7, 2025` in another year
- `statusText(view: Extract<SessionView, { kind: 'open' }>, now: number): string`: returns one of the `status` strings from Spec Copy. `pending` shows `Saving…`.
- `bootstrap.ts`: `createAppSession(): Promise<DocumentSession>`. It wires `RustDbDriver`, `TauriFileStore`, `PluginSettings`, `sys_working_dir`, `sys_computer_name` and `instanceId = crypto.randomUUID()`.
- `sessionContext.ts`:
  - `setSession(session: DocumentSession): void`
  - `getSession(): DocumentSession`
  - `canEdit(session): Readable<boolean>`: true only when the view is open and editable.
- **`Icon.svelte`:** props `{ name: string; class?: string }`. It renders `heroicons/24/outline/<name>.svg?raw`. Icon-only buttons must have `aria-label`.
- **Sidebar:**
  - Brand plus groups ported from `git show main:resources/views/layouts/app/sidebar.blade.php`: Dashboard `/`; heading "Plan" with Spending Plans `/spending-plans` and, only when `SELECT EXISTS(SELECT 1 FROM net_worth_accounts WHERE category = 'debt')`, Debt Payoff `/debt-payoff`; heading "Track" with Net Worth `/net-worth` and Expenses `/expenses`; Settings `/settings/file` at the bottom.
  - The debt query re-runs whenever `view.version` changes.
  - `StatusIndicator` sits in the sidebar footer.
- **Layout** (`+layout.svelte`):
  - On mount: `const s = await createAppSession(); setSession(s); await s.start();`.
  - Renders the shell only when `view.kind === 'open'`. Any other kind renders a plain line naming the kind until Task 11 adds the screens.
  - The main content wrapper has `role="main"`.
  - `ReadOnlyBanner` shows above the content when the view is open and read-only.
  - `Notice` shows a toast for `view.notice` and calls `dismissNotice()` after 4 s.
  - On a `view.version` change it calls `invalidateAll()`.
- **Placeholder pages:** `PageHeading` plus the line `This section is being rebuilt.`
- **Privacy page:** the text ported from `git show main:resources/views/privacy.blade.php`.
- **Window title:** `fileLabel(targetPath) — Astute Money` while a file is open, otherwise `Astute Money`.

- [ ] **Step 1: Write the failing tests:**
  - `formatRelative`: the 5 cases above, plus a future timestamp giving `just now`.
  - `statusText`:
    - saved → `Saved · last saved on This Mac, 2 min ago`
    - saving → `Saving…`
    - offline → `Can't reach server`
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement the helpers, components and pages.
- [ ] **Step 4:** Run `npm test` and `npm run check`. Expected: PASS and 0 errors.
- [ ] **Step 5:** Commit with `git commit -m "Add Vault app shell with status, read-only banner and placeholder pages"`.

---

### Task 11: Screens, menu and app lifecycle

**Files:**
- Create:
  - `src/lib/app/fileActions.ts`, `src/lib/app/menu.ts`, `src/lib/app/lifecycle.ts`
  - `src/lib/document/summary.ts`
  - `src/lib/screens/Welcome.svelte`, `src/lib/screens/Unreachable.svelte`, `src/lib/screens/LockWarning.svelte`, `src/lib/screens/Conflict.svelte`
  - `src/routes/settings/+page.ts` (redirect to `/settings/file`), `src/routes/settings/file/+page.svelte`
- Modify: `src/routes/+layout.svelte`, `src-tauri/src/lib.rs`
- Test: `src/lib/document/summary.test.ts`

**Interfaces:**
- `summary.ts`: `documentSummary(db: Db): Promise<{ spendingPlans: number; spendingPlanItems: number; netWorthAccounts: number; richLifeVisions: number; expenseAccounts: number; expenses: number; debtScenarios: number }>`.
- `fileActions.ts` uses `@tauri-apps/plugin-dialog`, with the filter `{ name: 'Astute Money', extensions: ['astute'] }`:
  - `newFileDialog(session)`: save dialog with default path `My Money.astute`, then `createFile`.
  - `openFileDialog(session)`
  - `importBackupDialog(session)`: open a `.json` file, read it with `TauriFileStore.readText`, `JSON.parse` (a parse failure shows `The file is not valid JSON.`), `validateBackup` (errors shown with `message`), a save dialog for the new file, then `importBackupTo`.
  - `saveAsDialog(session)`
  - `revealCurrentFile(session)`
  - Each catches `DocumentError` and shows its message with the dialog `message()`.
- **`menu.ts`:** `installAppMenu(session): Promise<void>` builds the menu with `@tauri-apps/api/menu` and rebuilds Open Recent (from the `recentFiles` setting) whenever the view's `targetPath` changes:
  - App menu: About, Hide, Hide Others, Show All (predefined), and a custom `Quit Astute Money` (CmdOrCtrl+Q) that runs `quitApp()`.
  - File menu: New… (CmdOrCtrl+N), Open… (CmdOrCtrl+O), Open Recent (submenu), Save As… (CmdOrCtrl+Shift+S), Show in Finder, Reconnect to Server, Close File (CmdOrCtrl+W).
  - Edit menu: predefined Undo, Redo, Cut, Copy, Paste, Select All. These are needed or text inputs lose their shortcuts.
  - Window menu: Minimize (predefined).
- **`lifecycle.ts`:** `installLifecycle(session): Promise<void>`.
  - Window `onFocusChanged(focused)` → `checkForChanges()`.
  - `pointerdown` or `keydown` on `window` → `noteActivity()`.
  - `onCloseRequested` → `preventDefault`, then `quitApp()`.
  - It listens for the Rust event `app://quit-requested`, which `lib.rs` emits on `RunEvent::ExitRequested { code: None }` after `api.prevent_exit()`, and calls `quitApp()`.
  - `quitApp()`: `const r = await session.close()`. If `r.unsavedChanges`, show `message(quitPending)`. Then `exit(0)` from `@tauri-apps/plugin-process`.
- **Screens:** `+layout.svelte` renders by `view.kind`:
  - `starting` → blank
  - `none` → `Welcome` (Create a new file… / Open a file… / Import from an Astute Money backup (.json)…), showing `error` if present
  - `unreachable` → `Unreachable`
  - `lockWarning` → `LockWarning` (a bits-ui Dialog over a blank shell)
  - `conflict` → `Conflict`
  - `open` → the shell
  - All copy comes from Spec Copy.
- **File page:**
  - Path and server.
  - Status (last saved by and when).
  - Buttons: Reconnect, Show in Finder, Save As…, Import from backup…
  - A "This file contains" list from `documentSummary`, which reloads on every `view.version` change.
  - Close File.

- [ ] **Step 1: Write the failing test:**
  - `documentSummary`: counts each table after `importBackup(fixture)`, giving 2/1/1/1/1/1/2 per the fixture.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement as specified, and add the `ExitRequested` handling in `src-tauri/src/lib.rs`.
- [ ] **Step 4:** Run `npm test`, `npm run check` and `cargo test --manifest-path src-tauri/Cargo.toml`. Expected: all PASS and 0 errors.
- [ ] **Step 5:** Run `npm run tauri dev` and check each flow by hand:
  - Create a file on the Desktop; the status shows Saved.
  - Quit and relaunch; the same file reopens.
  - Import the author's format-2 backup (from the export-completeness plan); the File page counts match the old app.
  - Cmd+C and Cmd+V work in a text field.
  - Close File returns to Welcome.
- [ ] **Step 6:** Commit with `git commit -m "Add welcome, unreachable, lock and conflict screens, native menu and quit handling"`.

---

### Task 12: Verify on the real setup (with the author)

This task can't be automated. It runs on the author's two Macs and their SMB share. Build with `npm run tauri build`, copy the `.app` to both Macs, and record the results in the PR description.

- [ ] **Step 1:** On Mac A, import the backup into `My Money.astute` on the share. Confirm the file and its `.lock` appear on the share, and that no `-wal`, `-shm` or `-journal` files appear there.
- [ ] **Step 2:** Open the file on Mac B while Mac A has it open. Expect the lock warning naming Mac A. Choose Open read-only and confirm the banner.
- [ ] **Step 3:** Quit on Mac A. On Mac B choose Open for editing, make a change, then switch to Mac A and launch. Mac A shows the change, and its status says it was last saved on Mac B.
- [ ] **Step 4:** Leave Mac A idle for 15 minutes with the app open, then edit on Mac B without any warning. Return to Mac A, click, and see `Loaded changes from {Mac B}.`
- [ ] **Step 5:** On Mac A, make a change and turn off Wi-Fi within a second. Expect read-only, `Can't reach server`, and the pending line. Turn Wi-Fi back on, and the change saves.
- [ ] **Step 6:** Restart Mac A without mounting the share and launch the app. It mounts the share, possibly with a password prompt, and opens the file. Repeat with the server off: it shows read-only data as of the last save.
- [ ] **Step 7:** Note whether macOS asked for network-volume permission. The check after an update happens in the release plan.

---

## What comes next (separate plans, written after this one lands)

- **Feature ports (Phase 3):** Net worth → Spending plans → Dashboard → Expenses, including the CSV import with xxh128 parity and the author's sample CSVs → Debt payoff. These build on `session.db`, `canEdit`, `view.version` and the PHP golden fixtures.
- **Release and switchover (Phase 4):** `tauri-action` with a universal `.dmg`, the updater key and `latest.json`, the macOS permission check after an update, README, site guide and download text, and merging to `main`.
