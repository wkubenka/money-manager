# Release, updates and switchover (Phase 4) design

The rewrite spec is `docs/superpowers/specs/2026-12-07-local-file-rewrite-design.md`; its Release and Repo layout sections are the starting point. This document settles how Phase 4 is built and how the author moves from the old app to the new one.

## Intent

The author still uses the old Electron app every day. Phase 4 ends that. Both of the author's Macs run v2, the author's data moves from the old app into one `.astute` file on their SMB share, and from then on the app updates itself from GitHub Releases. The why is the rewrite's own: open the same data from either Mac.

## Goals

- **Release build.** Pushing a `v*` tag builds a universal macOS `.dmg` plus the updater bundle and publishes them as a GitHub Release. The author decided on 2026-12-20 that releases don't start as drafts: a tag goes live with no step by hand.
- **Updates in the app.** The author chose a banner plus a menu item. The app checks for updates, shows a banner when one exists, and has **Astute Money → Check for Updates…**. "Update and restart" saves the file and releases its lock the way Quit does, then installs and relaunches.
- **Switchover.** The author approved the order in [Switchover](#switchover). It moves the author's data and both Macs to v2 without risking the data.
- **Docs and site.** The README, CLAUDE.md, the in-app privacy page and the marketing site describe the new app.

## Non-goals

- **Code signing and notarization.** The app stays unsigned, as the rewrite spec says, until v2.0.1 shows whether macOS asks for network-drive access again after an update.
- **Windows.**
- **The Debt Payoff page.** It is deferred to issue #23.
- **Any change to the old app.** There is no final v1.x release.

## Anti-goals

These would make the release a failure even if it technically works:

- **An update that loses work.** Restarting must not lose unsaved changes or leave a lock on the share that blocks the other Mac.
- **A release that fails its checks reaching either Mac.** A release goes live on its own, so the release run's tests and version guard are the gate.
- **A surprise for the old app.** The old app must not update itself into v2 or break in a way that matters.
- **Privacy text that's no longer true.** For example, text saying data stays "on your computer", or that the app contacts nothing.
- **Real financial data in the repo.** The author's backup file never enters the repository, which is public.

## Constraints

- **Platform and identity.** macOS only. Bundle identifier `com.astutemoney.app`, product name `Astute Money`. These match the old app, so installing v2 replaces the old app in Applications. The old app's data folder stays on disk.
- **The repository is public.** GitHub Releases, including `latest.json` and the update bundle, download without authentication, so the updater needs no token.
- **Version.** `2.0.0` is already set in `src-tauri/tauri.conf.json`, `package.json` and `src-tauri/Cargo.toml`, and the three must stay equal.
- **Updater signing key.** The author generates it once. Its private half and its password become repository secrets, named `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Claude never sees the private key. Its public half is committed in `tauri.conf.json`.
- **The old app's updater.** The old app is NativePHP/Electron with its updater enabled. It watches this repository's GitHub Releases (`wkubenka/money-manager`, release type `release`) for a `latest-mac.yml` file. The current latest release, v1.5.2, has one; v2 releases won't.
- **CI capacity.** GitHub sometimes never assigns a macOS runner ("not acquired by Runner"). A release run that fails this way is re-run, not debugged.
- **Document model rules (CLAUDE.md).** An update restart uses the existing close path (`closeFileAction`, as `quitApp` does), never a new way of writing back.

## Approaches

1. **`tauri-action` and the Tauri updater plugin (chosen).** The official action builds the universal `.dmg` and the signed updater bundle, and uploads them with a `latest.json` manifest. The official plugin reads that manifest from GitHub Releases, checks the signature, and installs. The rewrite spec already named both.
2. **A hand-written release workflow.** It would run `tauri build` and upload with `gh release`. Rejected: it rebuilds by hand the updater bundle, its signature and `latest.json`, which the action already produces.
3. **Another updater, such as Sparkle.** Rejected: it brings its own signing, an appcast to host and native code, for no gain over the plugin.

The author said "go for it" after I named approach 1.

## Release build

- **Trigger.** `.github/workflows/release.yml` runs on a push of a `v*` tag, on `macos-latest`.
- **It tests before it builds.** It runs the CI steps first (`npm ci`, `npm run check`, `npm test`, `cargo test`), so a tag on an untested commit can't ship. It also fails unless the tag equals `v` + the version in `tauri.conf.json`, `package.json` and `Cargo.toml`.
- **Universal build.** It installs the Rust targets `aarch64-apple-darwin` and `x86_64-apple-darwin`, then runs `tauri-action` with `--target universal-apple-darwin`.
- **Bundle settings.** `bundle.targets` becomes `["app", "dmg"]`, and `bundle.createUpdaterArtifacts` becomes `true`.
- **The release.** The run publishes a release named `Astute Money v<version>`, with no step by hand. It holds:
  - the `.dmg`;
  - the `.app.tar.gz` and its `.sig`;
  - `latest.json`.
- **It becomes the latest only when complete** *(my call)*. The release is published only after every file above is uploaded, so an updater never finds a latest release without `latest.json`, and a run that fails partway publishes nothing. For example, `tauri-action` uploads to a draft and the workflow's last step publishes it. `releases/latest` ignores drafts.
- **Secrets.** The signing secrets are passed to `tauri-action`, which also uses the default `GITHUB_TOKEN`.
- **Release notes:** builder's call. GitHub's generated notes are fine, or a single line.

## Updates in the app

### Plumbing

- **Plugins.** Add `tauri-plugin-updater` and `tauri-plugin-process`, on both the Rust and JS sides. Grant `updater:default` and the process plugin's restart permission in `src-tauri/capabilities/default.json`.
- **Config.** `plugins.updater` in `tauri.conf.json` gets:
  - `endpoints: ["https://github.com/wkubenka/money-manager/releases/latest/download/latest.json"]`;
  - `pubkey`: the author's public key.
- **Logic in a testable module.** The update logic lives in a module with no Svelte in it, so Vitest can drive it with a fake updater. Its states are:
  - nothing found;
  - available (with the version);
  - hidden for this run (Later);
  - downloading;
  - failed;
  - restarting.

  The banner and the menu are thin.
- **Dev builds.** In `npm run tauri dev` the automatic check is off. The menu item says "Updates are off in development builds." Running the updater against a dev binary is pointless and could replace the wrong thing.

### When it checks

- At launch, then every 6 hours while the app runs. The exact interval is the builder's call; the app may stay open for days.
- When the author picks **Check for Updates…**. It sits in the Astute Money menu, directly below About.
- An automatic check that fails (offline, or GitHub down) says nothing.
- A check gives up after 30 seconds and a download after 5 minutes, so a stalled connection ends as a failure.

### The banner

- **Placement.** It sits in the shell above the page content, styled like `ReadOnlyBanner`. When both show, the read-only banner comes first. It also shows on screens with no file open.
- **Available.** "Astute Money {version} is available." with **Later** and **Update and restart**.
  - **Later** hides it for the rest of this run. Later automatic checks in the same run don't bring it back, but **Check for Updates…** does.
- **Downloading.** "Downloading Astute Money {version}…", with both buttons disabled. A percentage is optional.
- **Failed.** "Couldn't download the update." with **Try again**. It stays through automatic checks, and **Try again** gets the newest release they found.

### Update and restart

The order matters. A failed download must leave the file open and untouched.

1. Download and verify the update. The plugin checks the signature.
2. Close the file through `closeFileAction(session)`, exactly as `quitApp` does: it writes back pending changes and deletes the lock. If writing back fails, the changes stay in the working copy on this Mac and go up at the next open, as they do on Quit. The update still installs and relaunches, just as Quit still exits *(my call)*. The relaunch reopens the file, which sends those changes up once the share is reachable. From here until the relaunch, the session refuses to open, create or import a file: the relaunch would kill it with its lock still on the share. If the install or relaunch fails, files open again.
3. Install the update.
4. Relaunch. The existing launch flow reopens the settings' `lastFile`.

**To verify:** `src-tauri/src/lib.rs` intercepts `RunEvent::ExitRequested` for the quit flow. `QuitState::intercept_exit` holds only an exit with no code, and lets one that carries a code pass through.

The process plugin's relaunch either requests an exit with Tauri's restart code or exits directly, so it should pass. Check it on a real build. If it's held, change `quit.rs` so a restart passes, with a Rust test.

In read-only mode the same path works, because closing has nothing to write.

### Check for Updates… results

- **An update exists.** The banner shows, even after Later. No extra dialog.
- **Up to date.** A message dialog: "You're up to date. Astute Money {current version}."
- **The check failed.** A message dialog: "Couldn't check for updates. Check your internet connection and try again."

## Switchover

The author approved this order on 2026-12-19:

1. **Keep using the old app** until v2.0.0 is released and installed.
2. **Prepare the signing key, when implementation starts** *(my call)*. The updater work needs the public key, so the plan commits the real one, never a placeholder.
   - The author runs `npx tauri signer generate -w ~/.tauri/astute-money.key`, which asks for a password.
   - The author adds the private key and the password as repository secrets, for example with `gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/astute-money.key`.
   - The author gives Claude the public key (`~/.tauri/astute-money.key.pub`) to commit.
3. **Release v2.0.0.**
   - The author, or Claude when asked, pushes the tag `v2.0.0`.
   - The release publishes when the run finishes. The author downloads the `.dmg` on one Mac, installs it, and does a first launch with System Settings → Privacy & Security → **Open Anyway**.
   - If it doesn't open or work, the fix ships as the next version. Nothing updates to v2.0.0 on its own, because the old app's updater can't install it.
4. **Install v2 on both Macs.** This replaces the old app on each. Its data folder stays.
   - **Exception: the Mac whose old app holds the author's data.** Do step 6's export there before installing v2, because installing removes the export button.
5. **Two-Mac checks on a scratch file on the share.** These are steps 2 to 7 of Task 12 in `docs/superpowers/plans/2026-12-07-tauri-foundation-and-document-model.md`:
   - the lock warning and read-only;
   - a change made on the other Mac;
   - releasing the lock after 15 minutes idle;
   - Wi-Fi off mid-save;
   - launching with the share unmounted, and with the server off;
   - whether macOS asked for network-volume access.

   A scratch file means a surprise costs nothing.
6. **Final export and import.**
   - The author exports a fresh backup from the old app (Settings → Data). The backup taken on 2026-12-19 will be stale by then.
   - In v2, **Import from an Astute Money backup (.json)…** on the Welcome screen, or **Import from backup…** on Settings → File, creates the real `.astute` file on the share. If an earlier test `My Money.astute` is still there, rename it first, with no Mac having it open.
   - The backup file is real financial data. It never goes into the repository; the author keeps or deletes it privately.
7. **Release v2.0.1** to test updates end to end.
   - Bump the three version numbers and tag. The release publishes on its own.
   - On each Mac, the banner appears; **Update and restart**; the app reopens the file.
   - Note whether macOS asks for network-drive access again. If it does, the author decides then whether to sign the app (an Apple Developer account at $99/yr, secrets, and notarization in CI).
   - Record the result in the rewrite spec's Release section.
8. **Docs and site** (next section).
   - The site build is Claude's.
   - Deploying is the author's: it runs `site/deploy.sh` with their AWS settings.

**After v2.0.0 publishes, check:** what the old app does now that a v2 release is the latest. Expected: its updater finds no `latest-mac.yml` and offers nothing. If it shows an error at every launch, that only lasts until the author installs v2 on that Mac, so it's acceptable.

## Docs and site

- **`README.md`.** Rewrite it for the new app:
  - macOS only;
  - your data in one file you choose, typically on your own server;
  - the features, without Debt Payoff;
  - installing (Open Anyway), updating in the app, and importing a backup from the old app;
  - development commands.
- **`CLAUDE.md`.**
  - Read the legacy app with `git show v1.5.2:<path>`, not `main:`, which is the new app on GitHub and only works today because the local `main` is stale.
  - Add a Releases section: bump the three version numbers, tag, and the run tests, builds and publishes; plus the secret names.
  - Add the updater module to the directory map.
- **The in-app privacy page (`src/routes/settings/privacy`).**
  - Your data lives in the `.astute` file you choose, often on your own server, not "locally on your computer".
  - Uninstalling doesn't delete that file.
  - The app checks GitHub Releases for updates at launch and every few hours, and sends no personal data.
- **`site/`.**
  - `index.html`: drop Debt Payoff.
  - `guide.html`:
    - macOS only, with Open Anyway;
    - your data in a file on a server;
    - importing a backup from the old app;
    - in-app updates;
    - drop Windows, the local database, and Settings → Data export.
  - Any other old-app text the builder finds on these pages: Windows downloads, the local database, JSON export, the Appearance setting, Debt Payoff.
  - `privacy.html`: match the in-app privacy page.
- **The rewrite spec.** Mark Phase 4 as built by this document.

## Calls made by Claude

The author chose the banner and menu item, approved the switchover order, and decided that releases publish with no draft step. Claude made these calls, and the author can overturn any of them:

- **The release run tests first**, and refuses a tag that doesn't match the version.
- **A release becomes the latest only once all its files are uploaded.**
- **Checks run at launch and every 6 hours.** An automatic check that fails says nothing.
- **Later hides the banner** for the rest of the run, unless the author picks Check for Updates….
- **Updates are off in dev builds.**
- **When the read-only banner shows too,** it comes first.
- **A failed write-back still installs and relaunches**, as Quit still exits.
- **The signing key is made when implementation starts**, and there's no placeholder key.
- **The two-Mac checks run on a scratch file** before the real data goes in.
- **CLAUDE.md reads the old app from the `v1.5.2` tag.**
- **The privacy pages are corrected**, along with the README and the site.

## Left to the builder

- The `tauri-action` version and its exact inputs, and the release notes.
- How the release is held back until its uploads finish.
- What to do if a release run fails partway. For example, delete its leftover draft before re-running if the action wouldn't reuse it.
- The banner's exact styling within the Vault theme, and whether downloading shows a percentage.
- The check interval (about 6 hours), and where the update state lives.
- How the version guard reads the three files.

## Risks to verify while building

- The relaunch passes through the Rust exit intercept (see [Update and restart](#update-and-restart)).
- The universal build works on `macos-latest`, with both Rust targets.
- The updater replaces an unsigned, ad-hoc-signed app in `/Applications` without an extra prompt.
- How the old app reacts to a v2 release (see [Switchover](#switchover)).
