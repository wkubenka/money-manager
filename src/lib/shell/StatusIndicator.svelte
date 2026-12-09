<script lang="ts">
	import { onMount } from 'svelte';
	import type { OpenView } from '../document/sessionTypes';
	import { statusText } from './statusText';

	let { view }: { view: OpenView } = $props();

	let now = $state(Date.now());

	onMount(() => {
		const timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});

	const text = $derived(statusText(view, now));
</script>

<p
	class="px-6 pb-3 text-[10px] leading-snug"
	class:text-vault-red={view.saveState === 'offline'}
	class:text-vault-muted={view.saveState !== 'offline'}
	role="status"
>
	{text}
</p>
