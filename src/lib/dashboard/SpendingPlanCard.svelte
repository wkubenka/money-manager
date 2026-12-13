<script lang="ts">
	import { monthName, type Ymd } from '../format/dates';
	import type { SpendingCategory } from '../spending/category';
	import type { Plan } from '../spending/plans';
	import { planCardRows, planIncomeText } from './dashboardView';

	let {
		plan,
		anyPlan,
		monthTotals,
		today
	}: {
		plan: Plan | null;
		anyPlan: boolean;
		monthTotals: Partial<Record<SpendingCategory, number>>;
		today: Ymd;
	} = $props();

	const rows = $derived(plan ? planCardRows(plan, monthTotals) : []);
</script>

{#if plan}
	<div class="rounded-xl border border-vault-card-bd bg-vault-card px-[26px] py-[22px]">
		<div class="mb-5 flex items-start justify-between">
			<div>
				<div class="eyebrow mb-3">Spending Plan — {monthName(today)}</div>
				<div class="font-display text-[20px] text-vault-text">{plan.name}</div>
			</div>
			<div class="text-right">
				<div class="font-display text-[22px] text-vault-text italic">
					{planIncomeText(plan)}<span class="font-sans text-[12px] text-vault-muted not-italic">/mo</span>
				</div>
				<a
					href="/spending-plans/{plan.id}/edit"
					class="mt-1.5 inline-block rounded-lg border border-vault-card-bd px-3 py-1 text-[11px] font-semibold text-vault-textsub transition-colors hover:bg-vault-card-hov"
				>
					Edit plan
				</a>
			</div>
		</div>

		<div class="flex flex-col gap-4">
			{#each rows as row (row.category)}
				<div>
					<div class="mb-1.5 flex items-center justify-between">
						<div class="flex items-center gap-2">
							<span class="size-[7px] rounded-full" style="background: {row.color};"></span>
							<span class="text-[13px] text-vault-text">{row.label}</span>
							<span
								class="rounded-full px-[7px] py-[2px] text-[10px] font-semibold {row.pillRed
									? 'bg-vault-red/15 text-vault-red'
									: 'bg-vault-textsub/15 text-vault-textsub'}"
								style="letter-spacing: 0.03em;"
							>
								{row.pillText}
							</span>
						</div>
						<div class="flex items-center gap-3">
							{#if row.detail.kind === 'spent'}
								<span class="text-[11px] text-vault-muted">{row.detail.spentText}</span>
								<span class="text-[11px] {row.detail.over ? 'text-vault-red' : 'text-vault-accent'}">
									{row.detail.remainingText}
								</span>
							{:else}
								<span class="text-[11px] {row.detail.negative ? 'text-vault-red' : 'text-vault-text'}">
									{row.detail.totalText}
								</span>
							{/if}
						</div>
					</div>
					<div class="h-[5px] overflow-hidden rounded-[2.5px] bg-vault-card-bd">
						<div
							class="h-full rounded-[2.5px] transition-[width] duration-500"
							style="width: {row.barPercent}%; background: {row.barRed
								? 'var(--color-vault-red)'
								: row.color}; opacity: 0.85;"
						></div>
					</div>
				</div>
			{/each}
		</div>
	</div>
{:else}
	<div class="rounded-xl border border-dashed border-vault-card-bd p-7 text-center">
		<div class="eyebrow mb-3">Spending Plan</div>
		{#if anyPlan}
			<div class="mb-3 font-display text-[18px] text-vault-textsub">No current spending plan</div>
			<a
				href="/spending-plans"
				class="inline-block rounded-lg border border-vault-card-bd px-4 py-2 text-[12px] font-semibold text-vault-textsub transition-colors hover:bg-vault-card-hov"
			>
				Choose a Plan
			</a>
		{:else}
			<div class="mb-3 font-display text-[18px] text-vault-textsub">Create your spending plan</div>
			<a
				href="/spending-plans/create"
				class="inline-block rounded-lg bg-vault-accent px-4 py-2 text-[12px] font-semibold text-vault-bg transition-colors hover:bg-vault-accent-hov"
			>
				Get Started
			</a>
		{/if}
	</div>
{/if}
