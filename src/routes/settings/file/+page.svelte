<script lang="ts">
	import {
		attempt,
		closeFileAction,
		importBackupDialog,
		revealCurrentFile,
		saveAsDialog
	} from '$lib/app/fileActions';
	import { getSession } from '$lib/app/sessionContext';
	import { documentSummary, type DocumentSummary } from '$lib/document/summary';
	import { statusText } from '$lib/shell/statusText';
	import Button from '$lib/ui/Button.svelte';
	import PageHeading from '$lib/ui/PageHeading.svelte';

	const session = getSession();
	const view = session.view;

	let summary = $state<DocumentSummary | null>(null);
	let busy = $state(false);

	// Reloads when the data changes (`version`) and when a different file opens (`targetPath`).
	$effect(() => {
		const v = $view;
		if (v.kind !== 'open') return;
		void v.version;
		void v.targetPath;
		let live = true;
		documentSummary(session.db)
			.then((s) => {
				if (live) summary = s;
			})
			.catch((e) => console.error('Astute Money: could not read the file summary.', e));
		return () => {
			live = false;
		};
	});

	async function run(action: () => Promise<unknown>) {
		busy = true;
		try {
			await attempt(action);
		} finally {
			busy = false;
		}
	}

	const rows = $derived(
		summary
			? [
					{ label: 'spending plans', count: summary.spendingPlans },
					{ label: 'spending plan items', count: summary.spendingPlanItems },
					{ label: 'net worth accounts', count: summary.netWorthAccounts },
					{ label: 'rich life visions', count: summary.richLifeVisions },
					{ label: 'expense accounts', count: summary.expenseAccounts },
					{ label: 'expenses', count: summary.expenses },
					{ label: 'debt scenarios', count: summary.debtScenarios }
				]
			: []
	);
</script>

{#if $view.kind === 'open'}
	<div class="max-w-2xl">
		<PageHeading title="File" subtitle="The file your data lives in." />

		<dl class="mb-6 space-y-3 text-[13px]">
			<div>
				<dt class="text-vault-muted">Path</dt>
				<dd class="break-all text-vault-text">{$view.targetPath}</dd>
			</div>
			<div>
				<dt class="text-vault-muted">Server</dt>
				<dd class="text-vault-text">{$view.server ?? 'the server'}</dd>
			</div>
			<div>
				<dt class="text-vault-muted">Status</dt>
				<dd class="text-vault-text">{statusText($view, Date.now())}</dd>
			</div>
		</dl>

		<div class="mb-8 flex flex-wrap gap-2">
			<Button disabled={busy} onclick={() => run(() => session.reconnect())}>Reconnect</Button>
			<Button disabled={busy} onclick={() => run(() => revealCurrentFile(session))}>Show in Finder</Button>
			<Button disabled={busy} onclick={() => run(() => saveAsDialog(session))}>Save As…</Button>
			<Button disabled={busy} onclick={() => run(() => importBackupDialog(session))}>Import from backup…</Button>
		</div>

		<h2 class="mb-2 text-[13px] font-semibold text-vault-text">This file contains</h2>
		<ul class="mb-8 space-y-1 text-[13px] text-vault-textsub">
			{#each rows as row (row.label)}
				<li>{row.count} {row.label}</li>
			{/each}
		</ul>

		<Button disabled={busy} onclick={() => run(() => closeFileAction(session))}>Close File</Button>
	</div>
{/if}
