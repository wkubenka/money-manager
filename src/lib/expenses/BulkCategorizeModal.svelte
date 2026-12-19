<script lang="ts">
	import { CATEGORY, type SpendingCategory } from '../spending/category';
	import Button from '../ui/Button.svelte';
	import Modal from '../ui/Modal.svelte';

	let {
		open = $bindable(),
		merchant,
		category,
		count,
		editable,
		busy,
		onconfirm,
		onclose
	}: {
		open: boolean;
		merchant: string;
		category: SpendingCategory;
		count: number;
		editable: boolean;
		busy: boolean;
		onconfirm: () => void;
		onclose: () => void;
	} = $props();

	const meta = $derived(CATEGORY[category]);
	const description = $derived(
		count === 1
			? `${count} other expense from ${merchant} is also uncategorized. Categorize it as ${meta.label} too?`
			: `${count} other expenses from ${merchant} are also uncategorized. Categorize them all as ${meta.label}?`
	);
</script>

<Modal bind:open eyebrow="Bulk categorize" title="Categorize similar expenses?" {description} {onclose}>
	{#snippet children()}
		<div
			class="mt-3 inline-flex items-center gap-1.5 rounded-md px-2.5 py-1"
			style="background: color-mix(in srgb, {meta.color} 14%, transparent); border: 1px solid color-mix(in srgb, {meta.color} 28%, transparent);"
		>
			<span class="size-2 rounded-sm" style="background: {meta.color};"></span>
			<span class="text-[11px] font-medium" style="color: {meta.color};">{meta.label}</span>
		</div>
	{/snippet}
	{#snippet actions()}
		<Button
			variant="ghost"
			onclick={() => {
				open = false;
				onclose();
			}}
			disabled={busy}
		>
			No thanks
		</Button>
		<Button variant="primary" onclick={onconfirm} disabled={!editable || busy}>Categorize all</Button>
	{/snippet}
</Modal>
