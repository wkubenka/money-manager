<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		onclick,
		children,
		type = 'button',
		disabled = false
	}: { onclick?: () => void; children: Snippet; type?: 'button' | 'submit'; disabled?: boolean } = $props();
</script>

<button
	{type}
	{onclick}
	{disabled}
	class="rounded-md border border-vault-card-bd bg-vault-card px-3 py-1.5 text-[12px] font-medium text-vault-text transition-colors hover:bg-vault-card-hov disabled:cursor-not-allowed disabled:opacity-50"
>
	{@render children()}
</button>
