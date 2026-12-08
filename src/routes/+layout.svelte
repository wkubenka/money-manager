<script lang="ts">
	import '../app.css';
	import { invalidateAll } from '$app/navigation';
	import { getCurrentWindow } from '@tauri-apps/api/window';
	import { onMount } from 'svelte';
	import { createAppSession } from '$lib/app/bootstrap';
	import { fileLabel } from '$lib/document/naming';
	import type { DocumentSession } from '$lib/document/session';
	import type { SessionView } from '$lib/document/sessionTypes';
	import Notice from '$lib/shell/Notice.svelte';
	import ReadOnlyBanner from '$lib/shell/ReadOnlyBanner.svelte';
	import SessionScope from '$lib/shell/SessionScope.svelte';
	import Sidebar from '$lib/shell/Sidebar.svelte';

	let { children } = $props();

	let session = $state<DocumentSession | null>(null);
	let view = $state<SessionView>({ kind: 'starting' });
	let lastVersion: number | null = null;

	onMount(() => {
		createAppSession().then(async (s) => {
			session = s;
			await s.start();
		});
	});

	$effect(() => {
		if (!session) return;
		return session.view.subscribe((v) => (view = v));
	});

	// Pages reload their data whenever the document's data may have changed underneath them.
	$effect(() => {
		if (view.kind !== 'open') {
			lastVersion = null;
			return;
		}
		if (lastVersion !== null && lastVersion !== view.version) void invalidateAll();
		lastVersion = view.version;
	});

	$effect(() => {
		const title = view.kind === 'open' ? `${fileLabel(view.targetPath)} — Astute Money` : 'Astute Money';
		void getCurrentWindow().setTitle(title);
	});
</script>

{#if session}
	<SessionScope {session}>
		{#if view.kind === 'open'}
			<div class="flex h-screen">
				<Sidebar {view} />
				<div class="flex min-w-0 flex-1 flex-col">
					{#if view.mode === 'readOnly'}
						<ReadOnlyBanner {view} {session} />
					{/if}
					<div role="main" class="flex-1 overflow-y-auto p-10">
						{@render children()}
					</div>
				</div>
			</div>
			<Notice message={view.notice} ondismiss={() => session?.dismissNotice()} />
		{:else}
			<p class="p-10 text-[13px] text-vault-textsub">{view.kind}</p>
		{/if}
	</SessionScope>
{/if}
