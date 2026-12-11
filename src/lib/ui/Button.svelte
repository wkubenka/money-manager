<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		onclick,
		children,
		type = 'button',
		disabled = false,
		variant = 'default',
		size = 'md',
		href
	}: {
		onclick?: () => void;
		children: Snippet;
		type?: 'button' | 'submit';
		disabled?: boolean;
		variant?: 'default' | 'primary' | 'danger' | 'ghost';
		size?: 'md' | 'sm' | 'xs';
		href?: string;
	} = $props();

	const variants = {
		default: 'border-vault-card-bd bg-vault-card text-vault-text hover:bg-vault-card-hov',
		primary: 'border-vault-accent bg-vault-accent text-vault-bg hover:border-vault-accent-hov hover:bg-vault-accent-hov',
		danger: 'border-vault-card-bd bg-vault-card text-vault-red hover:bg-vault-card-hov',
		ghost: 'border-transparent bg-transparent text-vault-textsub hover:bg-vault-card-hov hover:text-vault-text'
	};
	const sizes = { md: 'px-3 py-1.5 text-[12px]', sm: 'px-2.5 py-1 text-[12px]', xs: 'px-2 py-0.5 text-[11px]' };

	const classes = $derived(
		`inline-flex items-center justify-center gap-1.5 rounded-md border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]}`
	);
</script>

{#if href && !disabled}
	<a {href} class={classes}>{@render children()}</a>
{:else}
	<button {type} {onclick} {disabled} class={classes}>
		{@render children()}
	</button>
{/if}
