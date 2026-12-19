<script lang="ts">
	import { CATEGORY } from '../spending/category';
	import type { ExpenseTab } from './expenseList';
	import type { TabItem } from './expensesView';

	let {
		items,
		current,
		disabled,
		onselect,
		onnew
	}: {
		items: TabItem[];
		current: ExpenseTab;
		disabled: boolean;
		onselect: (tab: ExpenseTab) => void;
		onnew: () => void;
	} = $props();

	function tone(item: TabItem): string | null {
		if (item.warm) return 'var(--color-vault-warm)';
		if (item.tab === null && current.kind === 'category') return CATEGORY[current.category].color;
		return null;
	}

	function color(item: TabItem): string {
		return tone(item) ?? (item.selected ? 'var(--color-vault-text)' : 'var(--color-vault-muted)');
	}

	function border(item: TabItem): string {
		if (!item.selected) return 'transparent';
		return tone(item) ?? 'var(--color-vault-accent)';
	}
</script>

<div class="mb-4 flex flex-wrap items-center border-b border-vault-card-bd">
	{#each items as item (item.key)}
		{@const tab = item.tab}
		{#if tab === null}
			<span
				class="cursor-default px-[18px] py-2 text-[12px] font-medium"
				style="border-bottom: 2px solid {border(item)}; color: {color(item)};"
			>
				{item.label}
			</span>
		{:else}
			<button
				type="button"
				class="px-[18px] py-2 text-[12px] font-medium transition-all"
				style="border-bottom: 2px solid {border(item)}; color: {color(item)};"
				aria-pressed={item.selected}
				onclick={() => onselect(tab)}
			>
				{item.label}
			</button>
		{/if}
	{/each}
	<button
		type="button"
		class="ml-auto px-3.5 py-2 text-[11px] text-vault-muted transition-colors hover:text-vault-textsub disabled:cursor-not-allowed disabled:opacity-50"
		{disabled}
		onclick={onnew}
	>
		+ New account
	</button>
</div>
