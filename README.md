# Astute Money

A personal-finance app for macOS, inspired by Ramit Sethi's *I Will Teach You To Be Rich*. Track your net worth, build a conscious spending plan, and keep an eye on your expenses.

Your data lives in one `.astute` file that you choose, typically on your own server (an SMB share), so you can open it from either of your Macs. There is no account and no cloud service.

macOS only.

## Features

- **Dashboard.** Your net worth, your current spending plan, critical numbers and recent expenses, with a windfall split for unexpected income. Your Rich Life Vision sits here too: categorized goals that remind you what you're saving for.
- **Spending Plans.** Split take-home income across Fixed Costs, Investments, Savings and Guilt-Free Spending, and see each against its ideal range. One plan is marked current and shows on the Dashboard.
- **Net Worth.** Accounts in four categories: Assets, Investments, Savings and Debt. Net worth is Assets + Investments + Savings − Debt.
- **Expenses.** Track expenses across accounts, with a tab for uncategorized ones. Import a bank CSV, with duplicates skipped and known merchants categorized for you.

## Install

1. Download the `.dmg` from the [latest release](https://github.com/wkubenka/money-manager/releases/latest) and drag Astute Money into Applications.
2. The app isn't signed by Apple yet, so macOS blocks it the first time. Open it once, then go to System Settings → Privacy & Security and click **Open Anyway**.

## Updating

The app checks for updates when it starts and every few hours. When one is ready, a banner offers **Later** or **Update and restart**. You can also choose **Astute Money → Check for Updates…** at any time.

## Moving from the old app

The old Astute Money exported a JSON backup. To bring it in, choose **Import from an Astute Money backup (.json)…** on the Welcome screen, or **Import from backup…** on Settings → File when a file is open. You pick where to save the new `.astute` file.

## Development

Tauri 2, SvelteKit (Svelte 5), TypeScript, Tailwind CSS 4 and Vitest.

```bash
npm install
npm run tauri dev                                  # run the app
npm test                                           # Vitest
npm run check                                      # type and Svelte check
cargo test --manifest-path src-tauri/Cargo.toml    # Rust tests
```

## Releasing

1. Run `npm version X.Y.Z --no-git-tag-version`. It updates `package.json` and `package-lock.json`.
2. Set the same version in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, then run `cargo check --manifest-path src-tauri/Cargo.toml` to update `Cargo.lock`.
3. Commit, then tag and push:

```bash
git tag vX.Y.Z && git push origin vX.Y.Z
```

GitHub Actions checks the tag against the version, runs the tests, builds the universal app, and publishes the release. Installed copies pick it up through the update banner. See `CLAUDE.md` for the full steps.

## Marketing Site Deploy

```bash
S3_BUCKET=... CF_DISTRIBUTION_ID=... ./site/deploy.sh
```
