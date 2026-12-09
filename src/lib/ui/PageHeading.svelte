<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		subtitle,
		eyebrow,
		actions
	}: { title: string; subtitle?: string; eyebrow?: string; actions?: Snippet } = $props();
</script>

<div class="relative mb-7 flex w-full items-end justify-between gap-4">
	<div>
		{#if eyebrow}
			<div class="eyebrow mb-1.5" style="letter-spacing: 0.15em;">{eyebrow}</div>
		{/if}
		<h1 class="font-display text-[30px] leading-[1.1] text-vault-text">{title}</h1>
		{#if subtitle}
			<p class="mt-1.5 text-[13px] text-vault-textsub">{subtitle}</p>
		{/if}
	</div>
	{#if actions}
		<div class="flex items-center gap-2">
			{@render actions()}
		</div>
	{/if}
</div>
