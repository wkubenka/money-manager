<script lang="ts">
	import { getSession } from '../app/sessionContext';
	import { importBackupDialog, newFileDialog, openFileDialog } from '../app/fileActions';
	import Button from '../ui/Button.svelte';

	let { error }: { error: string | null } = $props();
	const session = getSession();

	let busy = $state(false);

	async function run(action: () => Promise<void>) {
		busy = true;
		try {
			await action();
		} finally {
			busy = false;
		}
	}
</script>

<div role="main" class="flex h-screen flex-col items-center justify-center gap-6 p-10 text-center">
	<div class="leading-none">
		<div class="font-serif text-[40px] leading-none font-normal text-vault-accent italic">Astute</div>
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
</div>
