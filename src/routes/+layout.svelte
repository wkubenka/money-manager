<script lang="ts">
	import '../app.css';
	import { invalidateAll } from '$app/navigation';
	import { getCurrentWindow } from '@tauri-apps/api/window';
	import { relaunch } from '@tauri-apps/plugin-process';
	import { onMount } from 'svelte';
	import { createAppSession } from '$lib/app/bootstrap';
	import { closeFileAction } from '$lib/app/fileActions';
	import { isFileDrag } from '$lib/expenses/csv/readCsvFile';
	import { installLifecycle } from '$lib/app/lifecycle';
	import { installAppMenu } from '$lib/app/menu';
	import { RecurringRunner } from '$lib/app/recurringRunner';
	import { fileLabel } from '$lib/document/naming';
	import type { DocumentSession } from '$lib/document/session';
	import type { SessionView } from '$lib/document/sessionTypes';
	import Conflict from '$lib/screens/Conflict.svelte';
	import LockWarning from '$lib/screens/LockWarning.svelte';
	import Unreachable from '$lib/screens/Unreachable.svelte';
	import Welcome from '$lib/screens/Welcome.svelte';
	import Notice from '$lib/shell/Notice.svelte';
	import ReadOnlyBanner from '$lib/shell/ReadOnlyBanner.svelte';
	import SessionScope from '$lib/shell/SessionScope.svelte';
	import Sidebar from '$lib/shell/Sidebar.svelte';
	import { TauriUpdateSource } from '$lib/updates/tauriUpdateSource';
	import UpdateBanner from '$lib/updates/UpdateBanner.svelte';
	import { UpdateController } from '$lib/updates/updateController';

	let { children } = $props();

	let session = $state<DocumentSession | null>(null);
	let updates = $state<UpdateController | null>(null);
	let view = $state<SessionView>({ kind: 'starting' });
	let startError = $state<string | null>(null);
	let lastVersion: number | null = null;

	onMount(() => {
		void boot();
	});

	async function boot() {
		try {
			const s = await createAppSession();
			session = s;
			const u = new UpdateController({
				source: new TauriUpdateSource(),
				enabled: !import.meta.env.DEV,
				refuseOpens: (refuse) => s.refuseOpens(refuse),
				closeFile: () => closeFileAction(s),
				relaunch,
			});
			updates = u;
			const recurring = new RecurringRunner(s);
			recurring.start();
			// The menu and lifecycle are conveniences: if either fails to install, the app still works.
			await installAppMenu(s, u).catch((e) => console.error('Astute Money: menu failed to install.', e));
			await installLifecycle(s, () => recurring.noteActivity()).catch((e) => console.error('Astute Money: lifecycle failed to install.', e));
			await s.start();
			u.startAutomaticChecks();
		} catch (e) {
			startError = e instanceof Error && e.message ? e.message : String(e);
		}
	}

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

	// A file dropped outside the import zone must not make the webview load it. Other drags (sorting) are untouched.
	function ignoreFileDrag(event: DragEvent) {
		if (isFileDrag(event.dataTransfer?.types)) event.preventDefault();
	}

	// Outside the import zone a file drag shows the no-drop cursor; the zone stops its own dragover before it gets here.
	function refuseFileDrag(event: DragEvent) {
		ignoreFileDrag(event);
		if (event.dataTransfer && isFileDrag(event.dataTransfer.types)) event.dataTransfer.dropEffect = 'none';
	}

	$effect(() => {
		const title = view.kind === 'open' ? `${fileLabel(view.targetPath)} — Astute Money` : 'Astute Money';
		void getCurrentWindow().setTitle(title);
	});
</script>

<svelte:window ondragover={refuseFileDrag} ondrop={ignoreFileDrag} />

{#if startError}
	<p role="alert" class="p-10 text-[13px] text-vault-red">Astute Money couldn't start: {startError}</p>
{:else if session}
	<SessionScope {session}>
		<div class="flex h-screen flex-col">
			{#if view.kind === 'open'}
				<div class="flex min-h-0 flex-1">
					<Sidebar {view} />
					<div class="flex min-w-0 flex-1 flex-col">
						{#if view.mode === 'readOnly'}
							<ReadOnlyBanner {view} {session} />
						{/if}
						{#if updates}
							<UpdateBanner controller={updates} />
						{/if}
						<div role="main" class="flex-1 overflow-y-auto p-10">
							<!-- Another document (another file, or a new one over this path) mounts pages fresh: nothing of the
							     old one's state carries over. Save As keeps the document, so pages and their input stay. -->
							{#key view.docId}
								{@render children()}
							{/key}
						</div>
					</div>
				</div>
				<Notice message={view.notice} ondismiss={() => session?.dismissNotice()} />
			{:else}
				{#if updates}
					<UpdateBanner controller={updates} />
				{/if}
				<div class="min-h-0 flex-1 overflow-y-auto">
					{#if view.kind === 'none'}
						<Welcome error={view.error} />
					{:else if view.kind === 'unreachable'}
						<Unreachable targetPath={view.targetPath} server={view.server} />
					{:else if view.kind === 'lockWarning'}
						<LockWarning targetPath={view.targetPath} lock={view.lock} />
					{:else if view.kind === 'conflict'}
						<Conflict targetPath={view.targetPath} otherComputer={view.otherComputer} />
					{/if}
				</div>
			{/if}
		</div>
	</SessionScope>
{/if}
