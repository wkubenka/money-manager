<script lang="ts">
	let { title, subtitle, eyebrow }: { title: string; subtitle?: string; eyebrow?: string } = $props();
</script>

<div class="relative mb-7 w-full">
	{#if eyebrow}
		<div class="eyebrow mb-1.5" style="letter-spacing: 0.15em;">{eyebrow}</div>
	{/if}
	<h1 class="font-display text-[30px] leading-[1.1] text-vault-text">{title}</h1>
	{#if subtitle}
		<p class="mt-1.5 text-[13px] text-vault-textsub">{subtitle}</p>
	{/if}
</div>
