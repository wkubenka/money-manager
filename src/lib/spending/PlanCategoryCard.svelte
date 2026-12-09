<script lang="ts">
	import { formatDollars, formatPercent } from '../format/money';
	import Badge from '../ui/Badge.svelte';
	import { CATEGORY } from './category';
	import { fixedCostsMiscellaneous, type CategorySummary } from './planMath';
	import type { Plan } from './plans';

	let { plan, summary }: { plan: Plan; summary: CategorySummary } = $props();

	const meta = $derived(CATEGORY[summary.category]);
	const items = $derived(plan.items.filter((i) => i.category === summary.category));
	const showMisc = $derived(summary.category === 'fixed_costs' && plan.fixedCostsMiscPercent > 0);
	const barWidth = $derived(Math.min(Math.max(summary.percent, 0), 100));
</script>

<div class="rounded-2xl border border-vault-card-bd bg-vault-card px-[26px] py-5">
	<div class="mb-3.5 flex items-center justify-between">
		<div class="flex items-center gap-2.5">
			<span class="size-2 rounded-full" style="background: {meta.color};"></span>
			<span class="font-display text-[16px] font-normal text-vault-text">{meta.label}</span>
			<Badge tone={summary.healthy ? 'accent' : 'warm'}>{formatPercent(summary.percent)}%</Badge>
			<span class="text-[11px] text-vault-muted">ideal: {meta.idealLabel}</span>
		</div>
		<span class="font-display text-[18px] font-light {summary.total < 0 ? 'text-vault-red' : 'text-vault-text'}">
			{formatDollars(summary.total)}
		</span>
	</div>

	<div class="h-1 w-full overflow-hidden rounded-full" style="background: {meta.color}26;">
		<div class="h-full rounded-full" style="width: {barWidth}%; background: {meta.color};"></div>
	</div>

	{#if items.length > 0}
		<div class="mt-3.5 flex flex-col">
			{#each items as item, i (item.id)}
				<div class="flex justify-between py-[7px] text-[12px] {i > 0 ? 'border-t border-vault-card-bd' : ''}">
					<span class="text-vault-textsub">{item.name}</span>
					<span class="text-vault-text">{formatDollars(item.amount)}</span>
				</div>
			{/each}
		</div>
	{/if}

	{#if showMisc}
		<div
			class="flex justify-between py-[7px] text-[12px] italic {items.length > 0 ? 'border-t border-vault-card-bd' : 'mt-3.5'}"
		>
			<span class="text-vault-textsub">Miscellaneous buffer ({plan.fixedCostsMiscPercent}%)</span>
			<span class="text-vault-text">{formatDollars(fixedCostsMiscellaneous(plan))}</span>
		</div>
	{/if}

	{#if summary.category === 'guilt_free'}
		<div class="mt-2.5 text-[11px] italic text-vault-muted">
			Automatically calculated — what's left after fixed costs, investments, and savings
		</div>
	{/if}
</div>
