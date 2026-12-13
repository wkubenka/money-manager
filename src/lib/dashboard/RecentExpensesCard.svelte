<script lang="ts">
	import type { RecentExpense } from './dashboardData';
	import { recentExpenseRows } from './dashboardView';

	let { expenses }: { expenses: RecentExpense[] } = $props();

	const rows = $derived(recentExpenseRows(expenses));
</script>

<div class="rounded-xl border border-vault-card-bd bg-vault-card px-6 py-5">
	<div class="mb-4 flex items-center justify-between">
		<div class="eyebrow">Recent Expenses</div>
		<a href="/expenses" class="text-[11px] text-vault-accent hover:text-vault-accent-hov">All →</a>
	</div>
	{#if rows.length === 0}
		<div class="text-[12px] text-vault-muted">No expenses yet.</div>
	{:else}
		<div class="flex flex-col">
			{#each rows as row, i (row.id)}
				{#if i > 0}
					<div class="h-px bg-vault-card-bd"></div>
				{/if}
				<div class="flex items-center justify-between py-2">
					<div class="flex min-w-0 items-center gap-2.5">
						<div
							class="flex size-7 flex-shrink-0 items-center justify-center rounded-md"
							style="background: {row.color
								? `color-mix(in srgb, ${row.color} 16%, transparent)`
								: 'var(--color-vault-card-bd)'};"
						>
							<span class="text-[11px] font-semibold" style="color: {row.color ?? 'var(--color-vault-textsub)'};">
								{row.initial}
							</span>
						</div>
						<div class="min-w-0">
							<div class="truncate text-[12px] text-vault-text">{row.merchant}</div>
							<div class="text-[10px] text-vault-muted">{row.dateText}</div>
						</div>
					</div>
					<span class="ml-2 flex-shrink-0 text-[12px] font-medium text-vault-text">{row.amountText}</span>
				</div>
			{/each}
		</div>
	{/if}
</div>
