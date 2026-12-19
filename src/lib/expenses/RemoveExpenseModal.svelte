<script lang="ts">
	import Button from '../ui/Button.svelte';
	import Modal from '../ui/Modal.svelte';

	let {
		open = $bindable(),
		editable,
		busy,
		onconfirm,
		onclose
	}: { open: boolean; editable: boolean; busy: boolean; onconfirm: () => void; onclose: () => void } = $props();
</script>

<Modal
	bind:open
	eyebrow="Remove expense"
	title="Remove this expense?"
	description="This action cannot be undone."
	{onclose}
>
	{#snippet actions()}
		<Button
			variant="ghost"
			onclick={() => {
				open = false;
				onclose();
			}}
			disabled={busy}
		>
			Cancel
		</Button>
		<Button variant="danger" onclick={onconfirm} disabled={!editable || busy}>Remove</Button>
	{/snippet}
</Modal>
