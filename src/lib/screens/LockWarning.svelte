<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { attempt } from '../app/fileActions';
	import { getSession } from '../app/sessionContext';
	import type { LockInfo } from '../document/lock';
	import { fileLabel } from '../document/naming';
	import { formatRelative } from '../format/relativeTime';
	import Button from '../ui/Button.svelte';

	let { targetPath, lock }: { targetPath: string; lock: LockInfo } = $props();
	const session = getSession();

	let busy = $state(false);

	const age = $derived(formatRelative(new Date(lock.heartbeatAt).toISOString(), Date.now()));

	async function run(action: () => Promise<unknown>) {
		busy = true;
		try {
			await attempt(action);
		} finally {
			busy = false;
		}
	}
</script>

<!-- A blank shell behind the dialog; Escape and outside clicks cancel, like the Cancel button. -->
<div class="h-screen"></div>

<Dialog.Root open onOpenChange={(open) => !open && !busy && session.cancelLockWarning()}>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 bg-black/60" />
		<Dialog.Content
			class="fixed top-1/2 left-1/2 w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-vault-card-bd bg-vault-card p-6"
		>
			<Dialog.Title class="sr-only">File open on another Mac</Dialog.Title>
			<Dialog.Description class="text-[14px] text-vault-text">
				{fileLabel(targetPath)} is open on {lock.computer} (last active {age}). Opening it here too can cause
				one Mac's changes to be lost.
			</Dialog.Description>
			<div class="mt-5 flex justify-end gap-2">
				<Button disabled={busy} onclick={() => session.cancelLockWarning()}>Cancel</Button>
				<Button disabled={busy} onclick={() => run(() => session.openFile(targetPath, { readOnly: true }))}>
					Open read-only
				</Button>
				<Button disabled={busy} onclick={() => run(() => session.openFile(targetPath, { ignoreLock: true }))}>
					Open anyway
				</Button>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
