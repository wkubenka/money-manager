<script lang="ts">
	import Icon from './Icon.svelte';

	let {
		icon,
		label,
		onclick,
		disabled = false,
		class: className = ''
	}: { icon: string; label: string; onclick?: () => void; disabled?: boolean; class?: string } = $props();
</script>

<button
	type="button"
	{onclick}
	{disabled}
	aria-label={label}
	title={label}
	class="inline-flex size-7 items-center justify-center rounded-md text-vault-textsub transition-colors hover:bg-vault-card-hov hover:text-vault-text disabled:cursor-not-allowed disabled:opacity-50 {className}"
>
	<Icon name={icon} />
</button>
