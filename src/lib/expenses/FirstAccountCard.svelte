<script lang="ts">
	import Button from '../ui/Button.svelte';
	import TextField from '../ui/TextField.svelte';

	let {
		editable,
		oncreate
	}: {
		editable: boolean;
		/** Resolves to an error message, or undefined once the account is created. */
		oncreate: (name: string) => Promise<string | undefined>;
	} = $props();

	let name = $state('');
	let error = $state<string>();
	let busy = $state(false);

	async function submit() {
		if (busy || !editable) return;
		busy = true;
		try {
			error = await oncreate(name);
			// No clear on success: the card unmounts once the page has an account. On a skipped or failed write the name stays.
		} finally {
			busy = false;
		}
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			void submit();
		}
	}
</script>

<div class="rounded-2xl border border-vault-card-bd bg-vault-card p-10 text-center">
	<div class="font-display mb-2 text-[22px] font-light text-vault-text">Get started</div>
	<div class="mb-6 text-[13px] text-vault-textsub">Create your first expense account to start tracking spending.</div>
	<div class="mx-auto flex max-w-sm items-start justify-center gap-2 text-left">
		<div class="flex-1">
			<TextField
				size="sm"
				ariaLabel="Account name"
				placeholder="e.g. Chase Checking"
				bind:value={name}
				{error}
				{onkeydown}
				disabled={!editable}
			/>
		</div>
		<Button size="sm" variant="primary" onclick={submit} disabled={!editable || busy}>Create</Button>
	</div>
</div>
