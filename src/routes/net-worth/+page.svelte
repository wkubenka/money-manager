<script lang="ts">
	import { liveQuery } from '$lib/app/liveQuery.svelte';
	import { canEdit, getSession } from '$lib/app/sessionContext';
	import { localToday } from '$lib/format/dates';
	import { ACCOUNT_CATEGORIES, ACCOUNT_CATEGORY } from '$lib/netWorth/accountCategory';
	import AccountCategoryCard from '$lib/netWorth/AccountCategoryCard.svelte';
	import { barSegments, categoryTotals, legend, netWorthOf, netWorthText } from '$lib/netWorth/netWorthMath';
	import { loadNetWorthPage } from '$lib/netWorth/pageData';
	import RetirementCard from '$lib/profile/RetirementCard.svelte';
	import { netWorthProjection } from '$lib/profile/retirement';
	import PageHeading from '$lib/ui/PageHeading.svelte';

	const editable = canEdit(getSession());
	// Read again at each load: the app reloads the pages at the first use on a new day.
	let today = $state(localToday());
	const q = liveQuery((db) => {
		today = localToday();
		return loadNetWorthPage(db);
	});

	const data = $derived(q.data);
	const totals = $derived(data ? categoryTotals(data.accounts) : null);
	const netWorth = $derived(totals ? netWorthOf(totals) : 0);
	const projection = $derived(
		data && totals ? netWorthProjection(data.profile, totals.investments, data.currentPlan, today) : null
	);
</script>

{#if !data || !totals}
	{#if q.error}
		<p class="text-[12px] text-vault-red">{q.error}</p>
	{/if}
{:else}
	<section class="mx-auto w-full max-w-[1320px]">
		<PageHeading eyebrow="Net Worth" title="What you own & owe" />

		{#if q.error}
			<p class="mb-4 text-[12px] text-vault-red">{q.error}</p>
		{/if}

		<div class="mb-6 rounded-2xl border border-vault-card-bd bg-vault-card px-7 py-6">
			<div class="mb-4 text-[42px] font-light {netWorth < 0 ? 'text-vault-red' : 'text-vault-text'}">
				{netWorthText(netWorth)}
			</div>
			<div class="mb-4 flex h-2 gap-0.5">
				{#each barSegments(totals) as segment (segment.category)}
					<div
						class="rounded-[3px]"
						style="width: {Math.max(0, segment.percent)}%; background: {ACCOUNT_CATEGORY[segment.category]
							.color}; opacity: 0.85;"
					></div>
				{/each}
			</div>
			<div class="flex flex-wrap gap-6">
				{#each legend(totals, 'netWorth') as row (row.category)}
					<div class="flex items-center gap-1.5">
						<span class="size-1.5 rounded-full" style="background: {row.color};"></span>
						<span class="text-[11px] text-vault-muted">{row.label}</span>
						<span class="text-[11px] font-medium {row.red ? 'text-vault-red' : 'text-vault-text'}">
							{row.amountText}
						</span>
					</div>
				{/each}
			</div>
		</div>

		<div class="grid gap-5" style="grid-template-columns: 1.7fr 1fr;">
			<div class="flex flex-col gap-4">
				{#each ACCOUNT_CATEGORIES as category (category)}
					<AccountCategoryCard
						{category}
						accounts={data.accounts.filter((a) => a.category === category)}
						editable={$editable}
						onchange={q.refresh}
					/>
				{/each}
			</div>
			<div>
				<RetirementCard profile={data.profile} {projection} onsaved={q.refresh} />
			</div>
		</div>
	</section>
{/if}
