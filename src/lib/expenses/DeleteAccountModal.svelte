<script lang="ts">
	import Button from '../ui/Button.svelte';
	import Modal from '../ui/Modal.svelte';

	let {
		open = $bindable(),
		editable,
		busy,
		onconfirm
	}: { open: boolean; editable: boolean; busy: boolean; onconfirm: () => void } = $props();
</script>

<Modal
	bind:open
	eyebrow="Delete account"
	title="Delete this account and all its expenses?"
	description="This action cannot be undone."
>
	{#snippet actions()}
		<Button variant="ghost" onclick={() => (open = false)} disabled={busy}>Cancel</Button>
		<Button variant="danger" onclick={onconfirm} disabled={!editable || busy}>Delete account</Button>
	{/snippet}
</Modal>
