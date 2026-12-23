<script lang="ts">
	import { onMount } from 'svelte';
	import { homeDir } from '@tauri-apps/api/path';
	import { getSession } from '../app/sessionContext';
	import { attempt, importBackupDialog, newFileDialog, openFileDialog } from '../app/fileActions';
	import { folderLabel, readRecentFiles } from '../app/recentFiles';
	import { fileLabel } from '../document/naming';
	import { PluginSettings } from '../settings/pluginSettings';
	import Button from '../ui/Button.svelte';

	const RECENT_SHOWN = 5;

	let { error }: { error: string | null } = $props();
	const session = getSession();

	let busy = $state(false);
	let recent = $state<string[]>([]);
	let home = $state<string | null>(null);

	onMount(async () => {
		try {
			recent = (await readRecentFiles(new PluginSettings())).slice(0, RECENT_SHOWN);
		} catch (e) {
			console.error('Astute Money: could not read the recent files.', e);
		}
		try {
			home = await homeDir();
		} catch {
			home = null;
		}
	});

	async function run(action: () => Promise<void>) {
		busy = true;
		try {
			await action();
		} finally {
			busy = false;
		}
	}
</script>

<div role="main" class="flex min-h-full flex-col items-center justify-center gap-6 p-10 text-center">
	<div class="leading-none">
		<div class="font-sans text-[40px] leading-none font-normal text-vault-accent italic">Astute</div>
		<div class="mt-1 text-[11px] tracking-[0.2em] text-vault-muted">MONEY</div>
	</div>

	{#if error}
		<p role="alert" class="max-w-md text-[13px] text-vault-red">{error}</p>
	{/if}

	<div class="flex flex-col items-stretch gap-2">
		<Button disabled={busy} onclick={() => run(() => newFileDialog(session))}>Create a new file…</Button>
		<Button disabled={busy} onclick={() => run(() => openFileDialog(session))}>Open a file…</Button>
		<Button disabled={busy} onclick={() => run(() => importBackupDialog(session))}>
			Import from an Astute Money backup (.json)…
		</Button>
	</div>

	{#if recent.length > 0}
		<section aria-labelledby="recent-files" class="w-full max-w-sm text-left">
			<h2 id="recent-files" class="mb-2 text-[11px] tracking-[0.2em] text-vault-muted uppercase">Recent files</h2>
			<ul class="flex flex-col gap-1">
				{#each recent as path (path)}
					<li>
						<button
							type="button"
							disabled={busy}
							onclick={() => run(() => attempt(() => session.openFile(path)))}
							class="w-full rounded-md border border-vault-card-bd bg-vault-card px-3 py-2 text-left transition-colors hover:bg-vault-card-hov disabled:cursor-not-allowed disabled:opacity-50"
						>
							<span class="block text-[13px] font-medium text-vault-text">{fileLabel(path)}</span>
							<span class="block truncate text-[11px] text-vault-muted">{folderLabel(path, home)}</span>
						</button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</div>
