<script lang="ts">
	import { attempt, newFileDialog, openFileDialog } from '../app/fileActions';
	import { getSession } from '../app/sessionContext';
	import { fileLabel } from '../document/naming';
	import Button from '../ui/Button.svelte';

	let { targetPath, server }: { targetPath: string; server: string | null } = $props();
	const session = getSession();

	let busy = $state(false);

	async function run(action: () => Promise<unknown>) {
		busy = true;
		try {
			await attempt(action);
		} finally {
			busy = false;
		}
	}
</script>

<div role="main" class="flex min-h-full flex-col items-center justify-center gap-6 p-10 text-center">
	<p class="max-w-md text-[15px] text-vault-text">
		Can't reach {fileLabel(targetPath)} on {server ?? 'the server'}.
	</p>
	<div class="flex gap-2">
		<Button disabled={busy} onclick={() => run(() => session.reconnect())}>Reconnect</Button>
		<Button disabled={busy} onclick={() => run(() => openFileDialog(session))}>Open another file…</Button>
		<Button disabled={busy} onclick={() => run(() => newFileDialog(session))}>Create a new file…</Button>
	</div>
</div>
