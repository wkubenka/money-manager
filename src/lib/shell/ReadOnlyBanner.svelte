<script lang="ts">
	import type { DocumentSession } from '../document/session';
	import type { OpenView } from '../document/sessionTypes';
	import { attempt } from '../app/fileActions';
	import Button from '../ui/Button.svelte';

	let { view, session }: { view: OpenView; session: DocumentSession } = $props();

	const savedAt = $derived(
		view.meta.lastSavedAt === null
			? 'the last save'
			: new Date(view.meta.lastSavedAt).toLocaleString(undefined, {
					month: 'short',
					day: 'numeric',
					hour: 'numeric',
					minute: '2-digit'
				})
	);
</script>

{#if view.readOnlyReason === 'unreachable'}
	<div class="flex items-center justify-between gap-4 border-b border-vault-card-bd bg-vault-card px-6 py-3 text-[13px] text-vault-warm">
		<div>
			<p>Can't reach {view.server ?? 'the server'}. Showing your data as of {savedAt}, read-only.</p>
			{#if view.hasPendingChanges}
				<p>Includes changes from this Mac that haven't been saved to the server yet.</p>
			{/if}
		</div>
		<Button onclick={() => attempt(() => session.reconnect())}>Reconnect</Button>
	</div>
{:else if view.readOnlyReason === 'openElsewhere'}
	<div class="flex items-center justify-between gap-4 border-b border-vault-card-bd bg-vault-card px-6 py-3 text-[13px] text-vault-warm">
		<div>
			<p>Opened read-only because it's open on {view.lockedBy ?? 'another Mac'}.</p>
			{#if view.hasPendingChanges}
				<p>Changes from this Mac haven't been saved to the server yet. They'll be saved when you open it for editing.</p>
			{/if}
		</div>
		<Button onclick={() => attempt(() => session.openFile(view.targetPath))}>Open for editing</Button>
	</div>
{/if}
