<script lang="ts">
	let {
		label,
		checked = $bindable(),
		disabled = false
	}: { label: string; checked: boolean; disabled?: boolean } = $props();
</script>

<label class="inline-flex items-center gap-2 text-[13px] text-vault-text">
	<input
		type="checkbox"
		bind:checked
		{disabled}
		class="size-4 rounded border-vault-input-bd bg-vault-input accent-vault-accent disabled:cursor-not-allowed disabled:opacity-50"
	/>
	{label}
</label>
