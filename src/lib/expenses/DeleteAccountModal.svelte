<script lang="ts">
	import Button from '../ui/Button.svelte';
	import Modal from '../ui/Modal.svelte';
	import { deleteAccountText } from './expensesView';

	let {
		open = $bindable(),
		editable,
		busy,
		recurring,
		onconfirm
	}: {
		open: boolean;
		editable: boolean;
		busy: boolean;
		/** How many recurring expenses the account has. */
		recurring: number;
		onconfirm: () => void;
	} = $props();
</script>

<Modal
	bind:open
	eyebrow="Delete account"
	title="Delete this account and all its expenses?"
	description={deleteAccountText(recurring)}
>
	{#snippet actions()}
		<Button variant="ghost" onclick={() => (open = false)} disabled={busy}>Cancel</Button>
		<Button variant="danger" onclick={onconfirm} disabled={!editable || busy}>Delete account</Button>
	{/snippet}
</Modal>
