<script lang="ts">
	import { ACCOUNT_CATEGORY } from '../netWorth/accountCategory';
	import type { Account } from '../netWorth/accounts';
	import { barSegments, categoryTotals, legend, netWorthOf, netWorthText } from '../netWorth/netWorthMath';
	import { uncategorizedNudge } from './dashboardView';

	let { accounts, uncategorizedCount }: { accounts: Account[]; uncategorizedCount: number } = $props();

	const totals = $derived(categoryTotals(accounts));
	const netWorth = $derived(netWorthOf(totals));
	const segments = $derived(barSegments(totals));
	const rows = $derived(legend(totals, 'dashboard'));
	const nudge = $derived(uncategorizedNudge(uncategorizedCount));
</script>

<div
	class="border-b border-vault-card-bd px-10 pt-8 pb-7"
	style="background: linear-gradient(160deg, var(--color-vault-card) 0%, var(--color-vault-bg) 80%);"
>
	<div class="mb-2.5 flex items-center justify-between">
		<div class="eyebrow" style="letter-spacing: 0.16em;">Your Net Worth</div>
		<a href="/net-worth" class="text-[11px] text-vault-muted transition-colors hover:text-vault-accent">
			Manage accounts →
		</a>
	</div>
	<div class="mb-5 flex items-end gap-5">
		<div class="font-display text-[52px] leading-none {netWorth < 0 ? 'text-vault-red' : 'text-vault-text'}">
			{netWorthText(netWorth)}
		</div>
	</div>
	{#if segments.length > 0}
		<div class="mb-3.5 flex h-[6px] gap-px overflow-hidden rounded-[3px]">
			{#each segments as segment (segment.category)}
				<div
					style="width: {segment.percent}%; background: {ACCOUNT_CATEGORY[segment.category].color}; opacity: 0.8;"
				></div>
			{/each}
		</div>
	{/if}
	<div class="flex flex-wrap gap-x-5 gap-y-1.5">
		{#each rows as row (row.category)}
			<div class="flex items-center gap-1.5">
				<span class="size-1.5 flex-shrink-0 rounded-full" style="background: {row.color};"></span>
				<span class="text-[11px] text-vault-muted">{row.label}</span>
				<span class="text-[11px] {row.red ? 'text-vault-red' : 'text-vault-text'}">{row.amountText}</span>
			</div>
		{/each}
		{#if nudge}
			<a href="/expenses" class="ml-auto flex items-center gap-1.5 text-[11px] text-vault-warm hover:text-vault-accent">
				<span class="size-1.5 rounded-full bg-vault-warm"></span>
				{nudge}
			</a>
		{/if}
	</div>
</div>
