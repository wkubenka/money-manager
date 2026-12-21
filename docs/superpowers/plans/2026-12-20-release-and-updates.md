# Release, updates and switchover (Phase 4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `v*` tag builds and publishes a universal macOS release, the app updates itself from it through a banner and a menu item, and the docs and site describe the new app.

**Architecture:** `.github/workflows/release.yml` runs the CI steps, checks the tag against the version, runs `tauri-action` into a draft, checks `latest.json`, then publishes. In the app, a Svelte-free `UpdateController` (in `src/lib/updates/`) owns every update decision behind an `UpdateSource` interface, so Vitest drives it with a fake. The banner, the menu item and a thin Tauri adapter sit on top of it. "Update and restart" closes the file through the existing `closeFileAction(session)` before installing.

**Tech Stack:** Tauri 2.13, `tauri-plugin-updater` and `tauri-plugin-process` (Rust and JS), SvelteKit with Svelte 5, Vitest, GitHub Actions with `tauri-apps/tauri-action`.

**Spec:** `docs/superpowers/specs/2026-12-19-release-and-updates-design.md` (approved 2026-12-20). Its parent is `docs/superpowers/specs/2026-12-07-local-file-rewrite-design.md`.

## Before Task 1: the signing key (the author)

The controller asks the author to do this before dispatching anything. Claude and its subagents never see the private key. The public key goes into Task 3's brief verbatim. No task commits a placeholder key.

1. `npx tauri signer generate -w ~/.tauri/astute-money.key` (it asks for a password).
2. `gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/astute-money.key`, then `gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (it prompts). On this repo, prefix both with `GH_TOKEN="$(gh auth token --user wkubenka)"`.
3. Paste the contents of `~/.tauri/astute-money.key.pub` into the chat.

## Global Constraints

- Never say "budget" in any copy, doc or comment; say "plan".
- macOS only. Bundle identifier `com.astutemoney.app`, product name `Astute Money`.
- The version is `2.0.0` in `src-tauri/tauri.conf.json`, `package.json` and `src-tauri/Cargo.toml`, and the three stay equal.
- The updater endpoint is exactly `https://github.com/wkubenka/money-manager/releases/latest/download/latest.json`.
- The secret names are exactly `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- An update restart closes the file with `closeFileAction(session)` from `src/lib/app/fileActions.ts`, exactly as `quitApp` does. Never add another way of writing back.
- Copy is exact, with straight apostrophes and the single-character ellipsis `…`:
  - banner: `Astute Money {version} is available.`, `Downloading Astute Money {version}…`, `Couldn't download the update.`, `Installing Astute Money {version}…`;
  - buttons: `Later`, `Update and restart`, `Try again`;
  - menu item: `Check for Updates…`;
  - dialogs: `You're up to date. Astute Money {current version}.`, `Couldn't check for updates. Check your internet connection and try again.`, `Updates are off in development builds.`
- The repository is public. No real financial data goes into any file, test, commit or PR text. That includes the author's backup JSON and the bank CSVs in `~/Downloads/Examples`.
- Nothing in this plan pushes a `v*` tag or publishes a release. The first tag is pushed after merge, with the author's go-ahead.
- Nothing in this plan installs a build into `/Applications`. The old app there still holds the author's data until the export (switchover step 6), and installing v2 replaces it. Builds run from scratch folders under their own identifier.
- Never open the share path with SQLite. Never use the author's real files for checks.
- Commit messages end with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_019m1Wik3xg6TXjXYP93xdcY
  ```

## Review Focus

1. **The relaunch is swallowed.** After the update installs, the app must reopen. Three things could stop it: the Rust exit intercept, the single-instance plugin, or `applicationShouldTerminate:` asking the frontend again. *Pinned by:* Task 6's rehearsal, on a real release build.
2. **A check lands mid-download.** A timer check or a menu check during a download or install must not put the banner back to "available" or start a second download. *Pinned by:* Task 2's `a check that lands mid-download leaves the banner alone`.
3. **A double click on Update and restart** must download and close the file once. *Pinned by:* Task 2's `a second click while downloading does nothing`.
4. **`latest.json` is missing one Mac's architecture.** The universal release must list both `darwin-aarch64` and `darwin-x86_64`, or one Mac never sees updates. *Pinned by:* Task 1's guard step, which runs before publishing.
5. **The banner on a screen with no file open** (Welcome, Unreachable, Lock warning, Conflict) must not push the screen's content off the window. *Pinned by:* Task 3's `h-screen` → `h-full` change, and Task 6's look at each screen with the banner showing.

---

### Task 1: The release workflow

**Files:**
- Create: `.github/workflows/release.yml`
- Create: `scripts/release/check-version.mjs`
- Modify: `.github/workflows/ci.yml` (the `on:` block)
- Modify: `src-tauri/tauri.conf.json` (`bundle`)

**Interfaces:**
- Produces: `node scripts/release/check-version.mjs <tag>`. It exits 0 when `<tag>` equals `v` + the version in all three files. Otherwise it prints each file whose version differs and exits 1. With no argument it reads `GITHUB_REF_NAME`.

- [ ] **Step 1: Write `scripts/release/check-version.mjs`.** Read `version` from `package.json` and `src-tauri/tauri.conf.json` as JSON. Read the first `version = "…"` line after `[package]` in `src-tauri/Cargo.toml`. Resolve paths from the script's own location, not the current directory.

- [ ] **Step 2: Check the guard.**
  - Run `node scripts/release/check-version.mjs v2.0.0; echo $?`. Expected: `0`.
  - Run `node scripts/release/check-version.mjs v2.0.1; echo $?`. Expected: three lines naming `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` with `2.0.0`, then `1`.
  - Run `node scripts/release/check-version.mjs 2.0.0; echo $?`. Expected: `1`, because a tag without the `v` doesn't match.

- [ ] **Step 3: Change the bundle settings** in `src-tauri/tauri.conf.json`: `"targets": ["app", "dmg"]`, and add `"createUpdaterArtifacts": true` to `bundle`.

- [ ] **Step 4: Write `.github/workflows/release.yml`.**
  - It runs `on: push: tags: ['v*']`, as one job on `macos-latest`, with `permissions: contents: write`.
  - Steps, in order:
    1. Checkout. `actions/setup-node@v4` with Node 22 and the npm cache. `dtolnay/rust-toolchain@stable` with `targets: aarch64-apple-darwin,x86_64-apple-darwin`.
    2. `node scripts/release/check-version.mjs` (it reads `GITHUB_REF_NAME`).
    3. `npm ci`, `npm run check`, `npm test`, `cargo test --manifest-path src-tauri/Cargo.toml`.
    4. `tauri-apps/tauri-action`. Pin the current release tag from its README. Pass:
       - `tagName: ${{ github.ref_name }}`;
       - `releaseName: 'Astute Money v__VERSION__'`;
       - `releaseDraft: true`;
       - `prerelease: false`;
       - `args: --target universal-apple-darwin`.

       Env: `GITHUB_TOKEN`, `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` from secrets.
    5. **Check `latest.json` before publishing.** Run `gh release download "$GITHUB_REF_NAME" -p latest.json`. Then run `jq -e '. as $d | $d.version and (["darwin-aarch64","darwin-x86_64"] | all(. as $p | $d.platforms[$p].url and $d.platforms[$p].signature))' latest.json`. It prints `false` and exits 1 if either platform's URL or signature is missing. If it fails, the run fails and the release stays a draft.
    6. **Publish.** Run `gh release edit "$GITHUB_REF_NAME" --draft=false --latest`, with `GH_TOKEN: ${{ github.token }}`.
  - A comment at the top says: releases publish with no step by hand (the author's decision, 2026-12-20), and the draft only holds the release back until its files are uploaded and checked.

- [ ] **Step 5: Stop CI running twice on a tag.** In `.github/workflows/ci.yml`, change `push:` to `push: { branches: ['**'] }`. A tag push then runs only the release workflow, which runs the same tests. *(Ruling: macOS runners are scarce here.)*

- [ ] **Step 6: Check the YAML parses and the app still passes.**
  - Run `ruby -ryaml -e 'YAML.load_file(".github/workflows/release.yml"); YAML.load_file(".github/workflows/ci.yml"); puts "ok"'`. Expected: `ok`.
  - Run `npm run check && npm test && cargo test --manifest-path src-tauri/Cargo.toml`. Expected: all pass. The release workflow first runs for real at v2.0.0, after merge.

- [ ] **Step 7: Commit** with the message `Build and publish releases from version tags`.

### Task 2: The update controller

**Files:**
- Create: `src/lib/updates/updateSource.ts`
- Create: `src/lib/updates/updateController.ts`
- Create: `src/lib/updates/updateController.test.ts`
- Create: `src/lib/updates/updateText.ts`
- Create: `src/lib/updates/updateText.test.ts`

**Interfaces:**
- Produces, in `updateSource.ts`:
  ```ts
  export interface FoundUpdate { readonly version: string; download(): Promise<void>; install(): Promise<void>; }
  export interface UpdateSource { check(): Promise<FoundUpdate | null>; }
  ```
- Produces, in `updateController.ts`:
  ```ts
  export type UpdateState =
    | { kind: 'none' }
    | { kind: 'available'; version: string }
    | { kind: 'hidden'; version: string }      // Later, for the rest of this run
    | { kind: 'downloading'; version: string }
    | { kind: 'failed'; version: string }
    | { kind: 'restarting'; version: string }; // file closing, installing, relaunching
  export type MenuCheckResult = 'found' | 'upToDate' | 'failed' | 'disabled';
  export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
  export interface UpdateControllerDeps {
    source: UpdateSource;
    enabled: boolean;                 // false in dev builds
    closeFile: () => Promise<void>;   // closeFileAction(session); never throws
    relaunch: () => Promise<void>;
  }
  export class UpdateController {
    constructor(deps: UpdateControllerDeps);
    readonly state: Readable<UpdateState>; // svelte/store
    checkAutomatically(): Promise<void>;
    checkFromMenu(): Promise<MenuCheckResult>;
    later(): void;
    updateAndRestart(): Promise<void>;
    startAutomaticChecks(intervalMs?: number): () => void; // returns stop
  }
  ```
- Produces, in `updateText.ts`:
  ```ts
  export type BannerAction = 'later' | 'update' | 'retry';
  export interface BannerView { message: string; actions: BannerAction[]; busy: boolean; }
  export const ACTION_LABELS: Record<BannerAction, string>;
  export function bannerView(state: UpdateState): BannerView | null;
  export function menuCheckMessage(result: MenuCheckResult, currentVersion: string): string | null;
  ```

**Rules the controller follows** (from the spec):
- **Busy states.** While the state is `downloading` or `restarting`, checks don't call `source.check()` and change nothing. `checkFromMenu()` then returns `'found'`, because the banner is already up.
- **Automatic checks.**
  - They change the state only from `none` or `available`: an update sets `available`, and nothing found sets `none`.
  - Errors are swallowed; they say nothing.
  - So `hidden` (Later) and `failed` survive automatic checks.
- **Menu checks.**
  - An update sets `available` from any non-busy state, including `hidden` and `failed`, and returns `'found'`.
  - Nothing found sets `none` and returns `'upToDate'`.
  - An error leaves the state alone and returns `'failed'`.
- **The update.** Every check that finds an update keeps that `FoundUpdate`. `updateAndRestart()` uses the kept one.
- **`updateAndRestart()`:**
  - It acts only from `available` or `failed`.
  - The order is `downloading` → `download()` → `restarting` → `closeFile()` → `install()` → `relaunch()`.
  - If `download()`, `install()` or `relaunch()` rejects, the state becomes `failed`, with a `console.error`.
  - A download failure never calls `closeFile()`.

- [ ] **Step 1: Write the failing tests** in `updateController.test.ts`. Use a fake source whose `check` resolves to a `FoundUpdate`, to `null`, or rejects. The fake update's `download` and `install` are `vi.fn`s that push `'download'` and `'install'` into one shared `calls` array. `closeFile` and `relaunch` push `'closeFile'` and `'relaunch'` into it. Use `get` from `svelte/store` for the state. With `update` = a fake `FoundUpdate` of version `'2.0.1'`:
  ```ts
  it('starts with nothing found')                     // get(c.state) → { kind: 'none' }
  it('an automatic check that finds an update makes it available')
                                                      // → { kind: 'available', version: '2.0.1' }
  it('an automatic check that fails says nothing')    // check rejects → resolves, state { kind: 'none' }
  it('does not check when disabled')                  // enabled: false → check not called;
                                                      // await c.checkFromMenu() → 'disabled'
  it('Later hides the update for the rest of the run')// later(); await checkAutomatically() →
                                                      // { kind: 'hidden', version: '2.0.1' }
  it('a menu check brings a hidden update back')      // → 'found', { kind: 'available', version: '2.0.1' }
  it('a menu check reports up to date')               // check → null: 'upToDate', { kind: 'none' }
  it('a menu check that fails leaves the banner alone')
                                                      // available, then check rejects → 'failed',
                                                      // still { kind: 'available', version: '2.0.1' }
  it('update and restart downloads, closes the file, installs, then relaunches')
                                                      // calls → ['download','closeFile','install','relaunch'];
                                                      // states seen in order include 'downloading' then 'restarting'
  it('a failed download leaves the file open and shows the failure')
                                                      // download rejects → calls ['download'];
                                                      // { kind: 'failed', version: '2.0.1' }
  it('a failed install shows the failure without relaunching')
                                                      // install rejects → calls ['download','closeFile','install'];
                                                      // { kind: 'failed', version: '2.0.1' }
  it('Try again after a failed download starts over')
                                                      // 2nd updateAndRestart → full order after the first 'download'
  it('a second click while downloading does nothing')
                                                      // download held on a deferred promise; two calls →
                                                      // download called once; after resolving, calls end
                                                      // ['download','closeFile','install','relaunch'] exactly
  it('a check that lands mid-download leaves the banner alone')
                                                      // during the held download: checkAutomatically() and
                                                      // checkFromMenu() ('found') → check called once in total,
                                                      // state still { kind: 'downloading', version: '2.0.1' }
  it('automatic checks leave a failed download alone')// failed, then checkAutomatically() finds 2.0.1 →
                                                      // still { kind: 'failed', version: '2.0.1' }
  it('checks at launch and every 6 hours until stopped')
                                                      // vi.useFakeTimers(); stop = startAutomaticChecks();
                                                      // check called 1×; advance UPDATE_CHECK_INTERVAL_MS → 2×;
                                                      // stop(); advance again → still 2×
  ```

- [ ] **Step 2: Write the failing tests** in `updateText.test.ts`:
  ```ts
  expect(bannerView({ kind: 'none' })).toBeNull();
  expect(bannerView({ kind: 'hidden', version: '2.0.1' })).toBeNull();
  expect(bannerView({ kind: 'available', version: '2.0.1' }))
    .toEqual({ message: 'Astute Money 2.0.1 is available.', actions: ['later', 'update'], busy: false });
  expect(bannerView({ kind: 'downloading', version: '2.0.1' }))
    .toEqual({ message: 'Downloading Astute Money 2.0.1…', actions: ['later', 'update'], busy: true });
  expect(bannerView({ kind: 'failed', version: '2.0.1' }))
    .toEqual({ message: "Couldn't download the update.", actions: ['retry'], busy: false });
  expect(bannerView({ kind: 'restarting', version: '2.0.1' }))
    .toEqual({ message: 'Installing Astute Money 2.0.1…', actions: [], busy: true });
  expect(ACTION_LABELS).toEqual({ later: 'Later', update: 'Update and restart', retry: 'Try again' });
  expect(menuCheckMessage('found', '2.0.0')).toBeNull();
  expect(menuCheckMessage('upToDate', '2.0.0')).toBe("You're up to date. Astute Money 2.0.0.");
  expect(menuCheckMessage('failed', '2.0.0'))
    .toBe("Couldn't check for updates. Check your internet connection and try again.");
  expect(menuCheckMessage('disabled', '2.0.0')).toBe('Updates are off in development builds.');
  ```
  The `restarting` text is the plan's ruling; the spec gives none.

- [ ] **Step 3: Run them to make sure they fail.** Run `npx vitest run src/lib/updates`. Expected: FAIL, because the modules don't exist yet.

- [ ] **Step 4: Implement `updateSource.ts`, `updateController.ts` and `updateText.ts`** to the Interfaces and rules above. Keep Svelte components out of these modules; the `svelte/store` `writable` is fine.

- [ ] **Step 5: Run the tests to make sure they pass.** Run `npx vitest run src/lib/updates`, then `npm run check`. Expected: PASS, with 0 errors and 0 warnings.

- [ ] **Step 6: Commit** with the message `Add the update controller and its text`.

### Task 3: Wire updates into the app

**Files:**
- Modify: `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `package.json`, `package-lock.json` (the two plugins)
- Modify: `src-tauri/src/lib.rs` (register the plugins)
- Modify: `src-tauri/capabilities/default.json`
- Modify: `src-tauri/tauri.conf.json` (`plugins.updater`)
- Create: `src/lib/updates/tauriUpdateSource.ts`
- Create: `src/lib/updates/UpdateBanner.svelte`
- Modify: `src/routes/+layout.svelte`
- Modify: `src/lib/app/menu.ts`
- Modify: `src/lib/screens/{Welcome,Unreachable,LockWarning,Conflict}.svelte` (`h-screen` → `h-full`)

**Interfaces:**
- Consumes: Task 2's `UpdateController`, `UpdateSource`, `FoundUpdate`, `bannerView`, `ACTION_LABELS` and `menuCheckMessage`.
- Produces: `export class TauriUpdateSource implements UpdateSource`. It wraps `check()` from `@tauri-apps/plugin-updater`, and its `FoundUpdate` calls that `Update`'s `download()` and `install()`. It also produces `installAppMenu(session: DocumentSession, updates: UpdateController): Promise<void>`, with the new second parameter.

- [ ] **Step 1: Add the plugins.**
  - Run `npm run tauri add updater` and `npm run tauri add process`. Check what they changed: the Cargo and npm dependencies, plugin registration in `lib.rs`, and capability entries.
  - Capabilities: keep `updater:default` and `process:allow-restart`, and nothing broader from the process plugin.
  - In `tauri.conf.json`, set `plugins.updater`:
    - `endpoints`: the Global Constraints URL;
    - `pubkey`: the author's public key from the brief, verbatim.

- [ ] **Step 2: Implement `TauriUpdateSource`** in `src/lib/updates/tauriUpdateSource.ts`. It is a thin adapter with no logic to test, like `TauriFileStore`.

- [ ] **Step 3: Implement `UpdateBanner.svelte`**, with props `{ controller: UpdateController }`.
  - It subscribes to `controller.state` and renders `bannerView(state)`; `null` renders nothing.
  - Style it like `ReadOnlyBanner`: `flex items-center justify-between gap-4 border-b border-vault-card-bd bg-vault-card px-6 py-3 text-[13px] text-vault-warm`.
  - Put the message in a `<p role="status">`.
  - Buttons use `Button` with the `ACTION_LABELS` text, all `disabled` when `busy`:
    - `update` is `variant="primary"`;
    - `later` and `retry` are the default variant.
  - Actions: `later` → `controller.later()`; `update` and `retry` → `controller.updateAndRestart()`.

- [ ] **Step 4: Wire it into `+layout.svelte`.**
  - In `boot()`, right after `createAppSession()`, create the controller:
    ```ts
    new UpdateController({
      source: new TauriUpdateSource(),
      enabled: !import.meta.env.DEV,
      closeFile: () => closeFileAction(s),
      relaunch,
    })
    ```
    `relaunch` is from `@tauri-apps/plugin-process`. Keep the controller in a `$state`.
  - Pass it to `installAppMenu(s, updates)`.
  - Call `updates.startAutomaticChecks()` after `s.start()` resolves.
  - Markup:
    - The root becomes `<div class="flex h-screen flex-col">`.
    - In the open view, the existing sidebar row becomes `flex min-h-0 flex-1`. Its right column stacks the `ReadOnlyBanner` (when read-only), then the `UpdateBanner`, then `role="main"`.
    - Every other view renders the `UpdateBanner`, then the screen inside `<div class="min-h-0 flex-1">`.
    - The four screens change their root `h-screen` to `h-full`, so they fill what's left below the banner.

- [ ] **Step 5: Add the menu item** in `src/lib/app/menu.ts`.
  - **Check for Updates…** goes directly below `{ item: { About: null } }`, before the first separator, with no accelerator. Build it with the existing `item(...)` helper, so it counts as activity and reports errors.
  - Its action:
    1. `const result = await updates.checkFromMenu()`.
    2. `const text = menuCheckMessage(result, await getVersion())`, with `getVersion` from `@tauri-apps/api/app`.
    3. If `text` isn't null, call `message(text, { title: 'Astute Money', kind: result === 'failed' ? 'error' : 'info' })` from `@tauri-apps/plugin-dialog`.

- [ ] **Step 6: Check it builds and the tests pass.** Run `npm run check && npm test && cargo test --manifest-path src-tauri/Cargo.toml`. Expected: all pass, and svelte-check reports 0 errors and 0 warnings.

- [ ] **Step 7: Check in dev.**
  - Launch with `npm run tauri dev -- --config .superpowers/drive/tauri.isolated.json`, so it gets its own settings and identifier and doesn't reopen the author's file.
  - Pick **Astute Money → Check for Updates…**. Expected: the dialog "Updates are off in development builds."
  - The Welcome screen shows no banner, and its layout is unchanged.

- [ ] **Step 8: Commit** with the message `Check for updates, with a banner and a menu item`.

### Task 4: The in-app privacy page, README, CLAUDE.md and the rewrite spec

**Files:**
- Modify: `src/routes/settings/privacy/+page.svelte`
- Modify: `README.md`
- Modify: `CLAUDE.md`
- Modify: `docs/superpowers/specs/2026-12-07-local-file-rewrite-design.md` (Build order item 4)

Every fact below comes from the spec's [Docs and site](../specs/2026-12-19-release-and-updates-design.md#docs-and-site) section. The wording is the builder's.

- [ ] **Step 1: The privacy page.**
  - Set "Last updated" to the day of the change, for example `December 20, 2026`.
  - Your data lives in the `.astute` file you choose, often on your own server, not on your computer in a local database.
  - Uninstalling doesn't delete that file. To remove your data, delete the file, plus the working copy on each Mac: `~/Library/Application Support/com.astutemoney.app/working` (`sys_working_dir` in `src-tauri/src/system.rs`).
  - The app checks GitHub Releases for updates at launch and every few hours, and sends no personal data. Keep the "What We Don't Do" list where it's still true.

- [ ] **Step 2: `README.md`.** Rewrite it for the new app:
  - macOS only;
  - your data in one file you choose, typically on your own server;
  - the features: Dashboard, Spending Plans, Net Worth, Expenses with CSV import, Rich Life Vision. No Debt Payoff;
  - installing from the latest release's `.dmg`, then System Settings → Privacy & Security → **Open Anyway** at first launch;
  - updating in the app, with the banner and **Check for Updates…**;
  - importing a backup from the old app with **Import from backup…** (on the Welcome screen, and in Settings → File);
  - the development commands from CLAUDE.md, and how to release (Step 3).

- [ ] **Step 3: `CLAUDE.md`.**
  - **Legacy section.** Read the old app with `git show v1.5.2:<path>`; `main` is the new app.
  - **Directory map.** Add `src/lib/updates/`: the update controller and its text, the Tauri adapter, and the banner.
  - **A new `## Releases` section:**
    - Bump the version with `npm version X.Y.Z --no-git-tag-version`, which updates `package.json` and `package-lock.json`. Then edit `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, and let Cargo update `Cargo.lock`.
    - Commit, then `git tag vX.Y.Z && git push origin vX.Y.Z`.
    - `.github/workflows/release.yml` checks the tag against the three versions, runs the tests, builds the universal app, checks `latest.json`, and publishes, with no step by hand.
    - The secret names.
    - Local bundles: `npx tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'` builds without the signing key.
    - A failed run may leave a draft. Delete it, and the tag if needed, before re-running.

- [ ] **Step 4: The rewrite spec.** In Build order item 4, add that it is designed in `docs/superpowers/specs/2026-12-19-release-and-updates-design.md` and built by this plan.

- [ ] **Step 5: Check for leftover old-app text.**
  - Run `grep -n -i -E "budget|windows|\.exe|debt payoff|debt-free|avalanche|snowball|sqlite database|locally on your|stored locally|settings → data|appearance|laravel|nativephp|php artisan" README.md src/routes/settings/privacy/+page.svelte`.
  - Expected: no output.
  - Also run `npm run check`. Expected: 0 errors and 0 warnings.

- [ ] **Step 6: Commit** with the message `Describe the new app in the README, privacy page and CLAUDE.md`.

### Task 5: The marketing site

**Files:**
- Modify: `site/index.html`, `site/guide.html`, `site/privacy.html`

The facts are the spec's; the copy and layout are the builder's, in the pages' existing style. The site is plain HTML with the Tailwind CDN. Don't deploy it; the author runs `site/deploy.sh`.

- [ ] **Step 1: `index.html`.**
  - Remove the Debt Payoff feature card.
  - Replace "100% local… never leaves your machine" and the "Local-first" eyebrow and meta description with what's true now:
    - your data is one file you choose, typically on your own server;
    - there's no cloud service, account or subscription;
    - the app contacts only GitHub, to check for updates.
  - Say macOS only near the download buttons.

- [ ] **Step 2: `guide.html`.**
  - Installing: macOS only. Download the `.dmg`, drag the app to Applications, and use **Open Anyway** at first launch. Drop the Windows section and the meta description's "and Windows".
  - Your file: choose where it lives with File → New or Open. A file on a server opens from either Mac. When another Mac has it open, it opens read-only.
  - Moving from the old app: export from the old app's Settings → Data first, because installing v2 replaces the old app. Then use **Import from backup…** on the Welcome screen (also in Settings → File).
  - Updates: the banner, **Update and restart**, and **Check for Updates…**.
  - Remove:
    - the Debt Payoff section, its table-of-contents link, and the Net Worth line saying debt rates feed the Debt Payoff calculator;
    - the local database text;
    - Settings → Data export and import;
    - "install it over your existing installation".

- [ ] **Step 3: `privacy.html`.** Match Task 4's in-app privacy page: the file you choose, uninstalling, and update checks.

- [ ] **Step 4: Check for leftover old-app text.**
  - Run `grep -n -i -E "budget|windows|\.exe|debt payoff|debt-free|avalanche|snowball|sqlite|locally|local-first|100% local|never leaves|settings &rarr; data|appearance" site/*.html`.
  - Expected: no output. The Net Worth "Debt" account category is still correct and isn't matched.
  - Open each page in a browser from `file://` and check the layout isn't broken.

- [ ] **Step 5: Commit** with the message `Update the site for the new app`.

### Task 6: Rehearse an update on a real build, and the author's look

The controller runs this task (Claude), with the author. It doesn't go to an implementer subagent. Nothing here touches `/Applications`, the share, the author's files or the author's signing key.

- [ ] **Step 1: Make a throwaway key and config** in the session scratchpad, under `rehearsal/`.
  - Generate a throwaway key: `npx tauri signer generate -w <scratch>/rehearsal/key --ci -p ''`. It isn't the author's key and never leaves the scratchpad.
  - Write `rehearsal.json`, a config override:
    - `identifier: "com.astutemoney.app.rehearsal"`;
    - `bundle.targets: ["app"]`;
    - `plugins.updater.endpoints: ["http://127.0.0.1:8765/latest.json"]`;
    - `plugins.updater.pubkey`: the throwaway public key;
    - `plugins.updater.dangerousInsecureTransportProtocol: true`.

- [ ] **Step 2: Build version A (2.0.0) and version B (2.0.1).**
  - Build with `TAURI_SIGNING_PRIVATE_KEY="$(cat <key>)" TAURI_SIGNING_PRIVATE_KEY_PASSWORD='' npx tauri build --config <rehearsal.json>`. For B, add `--config '{"version":"2.0.1"}'`.
  - Keep A's `.app` in `<scratch>/rehearsal/A/`, and copy it to `<scratch>/rehearsal/installed/`. An update replaces the `installed/` copy, so check 7 starts again from `A/`.
  - Put B's `.app.tar.gz` and a matching `latest.json` (version `2.0.1`, this Mac's `darwin-<arch>` key, B's `.sig` contents, the tarball's URL) in `<scratch>/rehearsal/server/`.
  - Serve that folder with `python3 -m http.server 8765 --bind 127.0.0.1`.

- [ ] **Step 3: The author runs the rehearsal** on the `installed/` copy of A. They open it from Finder and create a scratch file in a scratch folder with File → New. Check that:
  1. Within a few seconds of launch, the banner says "Astute Money 2.0.1 is available.".
  2. **Later** hides it, and **Check for Updates…** brings it back.
  3. With the banner up, Welcome (after Close File) still fits the window (Review Focus 5).
  4. After an edit, with the file open again, **Update and restart**:
     - shows "Downloading…", then "Installing…";
     - the lock file disappears from the scratch folder;
     - the app reopens on its own (Review Focus 1);
     - About says 2.0.1;
     - the file reopens with the edit.
  5. **Check for Updates…** in B says "You're up to date. Astute Money 2.0.1."
  6. With the server stopped, **Check for Updates…** says "Couldn't check for updates…". A relaunch with the server stopped shows nothing.
  7. Copy A from `A/` back into `installed/`, and remove the tarball from `server/` (keep `latest.json`). **Update and restart** says "Couldn't download the update.", and the file stays open and editable.

- [ ] **Step 4: If the app doesn't reopen in check 4**, follow superpowers:systematic-debugging. Find which of the three paths in Review Focus 1 holds the exit.
  - If it's the intercept, change `src-tauri/src/quit.rs` so a restart passes, and add a Rust test to its `tests` module.
  - Re-run the rehearsal.
  - Commit any fix with a message naming the cause.

- [ ] **Step 5: Record the results.** Write the rehearsal results in the PR description, with no file paths from the author's machine. Then clean up: delete `<scratch>/rehearsal/` and stop the server. The rehearsal app's settings live under its own identifier; leave them.

## After merge: the switchover (the author, with Claude)

These run in the order of the spec's [Switchover](../specs/2026-12-19-release-and-updates-design.md#switchover) section, steps 3 to 8. They aren't tasks for subagents:

1. **Release v2.0.0.** With the author's go-ahead, push the tag `v2.0.0` on the merge commit, then watch the run.
2. **Install on one Mac.** The author installs the `.dmg` on a Mac whose old app doesn't hold the data, then uses Open Anyway.
3. **Check the old app.** On the data Mac, see how the old app reacts to a v2 release being the latest.
4. **Export on the data Mac**, then install v2 there.
5. **Two-Mac checks** on a scratch file on the share: Task 12, steps 2 to 7, of the foundation plan.
6. **Import.** **Import from backup…** creates the real file. The backup never enters the repo.
7. **Release v2.0.1** to test updates on both Macs, and whether macOS asks for network-drive access again. Record the result in the rewrite spec's Release section.
8. **Deploy the site** (the author).
