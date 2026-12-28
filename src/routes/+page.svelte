<script lang="ts">
	import { liveQuery } from '$lib/app/liveQuery.svelte';
	import { canEdit, getSession } from '$lib/app/sessionContext';
	import CriticalNumbersCard from '$lib/dashboard/CriticalNumbersCard.svelte';
	import { loadDashboard } from '$lib/dashboard/dashboardData';
	import NetWorthHero from '$lib/dashboard/NetWorthHero.svelte';
	import RecentExpensesCard from '$lib/dashboard/RecentExpensesCard.svelte';
	import SpendingPlanCard from '$lib/dashboard/SpendingPlanCard.svelte';
	import { localToday } from '$lib/format/dates';
	import RichLifeVisionCard from '$lib/visions/RichLifeVisionCard.svelte';
	import { loadVisionBoard } from '$lib/visions/visions';

	const editable = canEdit(getSession());
	// Read again at each load: the app reloads the pages at the first use on a new day.
	let today = $state(localToday());
	const q = liveQuery((db) => {
		const now = localToday();
		today = now;
		return loadDashboard(db, now);
	});
	const visions = liveQuery(loadVisionBoard);

	const data = $derived(q.data);
</script>

<!-- The page has no visible title (the hero leads), but VoiceOver's heading list needs one. -->
<h1 class="sr-only">Dashboard</h1>

{#if !data}
	{#if q.error}
		<p class="text-[12px] text-vault-red">{q.error}</p>
	{/if}
{:else}
	<!-- The hero runs edge to edge, as in the old app: cancel the main area's padding. -->
	<div class="-m-10">
		<NetWorthHero accounts={data.accounts} uncategorizedCount={data.uncategorizedCount} />

		{#if q.error}
			<p class="px-10 pt-6 text-[12px] text-vault-red">{q.error}</p>
		{/if}

		<div class="grid gap-5 px-10 py-6 pb-10 lg:grid-cols-[1.15fr_0.85fr]">
			<div class="flex flex-col gap-5">
				<SpendingPlanCard
					plan={data.currentPlan}
					anyPlan={data.anyPlan}
					monthTotals={data.monthTotals}
					{today}
				/>
				{#if visions.error}
					<p class="text-[12px] text-vault-red">{visions.error}</p>
				{/if}
				{#if visions.data}
					<RichLifeVisionCard board={visions.data} editable={$editable} onchange={visions.refresh} />
				{/if}
			</div>

			<div class="flex flex-col gap-5 self-start">
				<CriticalNumbersCard
					accounts={data.accounts}
					plan={data.currentPlan}
					profile={data.profile}
					{today}
					editable={$editable}
					onsaved={q.refresh}
				/>
				<RecentExpensesCard expenses={data.recentExpenses} />
			</div>
		</div>
	</div>
{/if}
