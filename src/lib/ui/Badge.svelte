<script lang="ts">
	import type { Snippet } from 'svelte';

	let { tone, children }: { tone: 'accent' | 'warm' | 'muted'; children: Snippet } = $props();

	const tones = {
		accent: 'border-vault-accent text-vault-accent',
		warm: 'border-vault-warm text-vault-warm',
		muted: 'border-vault-card-bd text-vault-muted'
	};
</script>

<span class="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium {tones[tone]}">
	{@render children()}
</span>
