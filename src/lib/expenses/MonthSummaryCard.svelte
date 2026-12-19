<script lang="ts">
	import { formatCents, rawDollars } from '../format/money';
	import { CATEGORY, SPENDING_CASES, type SpendingCategory } from '../spending/category';
	import Icon from '../ui/Icon.svelte';
	import type { ExpenseTotals } from './expenseList';

	let {
		totals,
		monthLabel,
		showHistory = $bindable(),
		onselectcategory
	}: {
		totals: ExpenseTotals;
		monthLabel: string;
		showHistory: boolean;
		onselectcategory: (category: SpendingCategory) => void;
	} = $props();
</script>

<div class="mb-5 rounded-2xl border border-vault-card-bd bg-vault-card px-[26px] py-[22px]">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<div class="eyebrow">{monthLabel}</div>
			<div class="font-display mt-1.5 text-[32px] leading-none font-light text-vault-text">
				${formatCents(totals.monthTotal, 2)}
			</div>
		</div>
		{#if totals.monthTotal > 0}
			<div class="flex flex-wrap justify-end gap-2.5">
				{#each SPENDING_CASES as category (category)}
					{@const total = totals.categoryTotals[category]}
					{#if total > 0}
						{@const color = CATEGORY[category].color}
						<button
							type="button"
							class="min-w-[110px] rounded-lg px-3.5 py-2 text-center transition hover:brightness-110"
							style="background: color-mix(in srgb, {color} 12%, transparent); border: 1px solid color-mix(in srgb, {color} 28%, transparent);"
							onclick={() => onselectcategory(category)}
						>
							<div class="text-[10px] font-semibold tracking-[0.04em]" style="color: {color};">
								{CATEGORY[category].label}
							</div>
							<div class="font-display mt-0.5 text-[16px] font-light text-vault-text">{rawDollars(total)}</div>
						</button>
					{/if}
				{/each}
			</div>
		{/if}
	</div>
</div>

{#if totals.history.length > 0}
	<div class="mb-5">
		<button
			type="button"
			class="flex items-center gap-1.5 text-[12px] text-vault-textsub transition-colors hover:text-vault-text"
			aria-expanded={showHistory}
			onclick={() => (showHistory = !showHistory)}
		>
			<Icon name="chevron-right" class="size-3.5 transition-transform {showHistory ? 'rotate-90' : ''}" />
			Previous months
		</button>
		{#if showHistory}
			<div class="mt-3 flex flex-col gap-2.5">
				{#each totals.history as month (month.month)}
					<div class="rounded-2xl border border-vault-card-bd bg-vault-card px-[22px] py-3.5">
						<div class="flex flex-wrap items-center justify-between gap-3">
							<span class="text-[13px] text-vault-textsub">{month.label}</span>
							<div class="flex flex-wrap items-center gap-3">
								<div class="flex flex-wrap gap-2">
									{#each SPENDING_CASES as category (category)}
										{@const total = month.categories[category]}
										{#if total}
											{@const color = CATEGORY[category].color}
											<span
												class="rounded-[5px] px-2 py-[3px] text-[10px]"
												style="background: color-mix(in srgb, {color} 12%, transparent); color: {color};"
											>
												{CATEGORY[category].label}: {rawDollars(total)}
											</span>
										{/if}
									{/each}
								</div>
								<span class="font-display text-[16px] font-light text-vault-text">{rawDollars(month.total)}</span>
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>
{/if}
