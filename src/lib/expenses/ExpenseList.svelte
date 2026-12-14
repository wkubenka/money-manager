<script lang="ts">
	import type { SpendingCategory } from '../spending/category';
	import Button from '../ui/Button.svelte';
	import Icon from '../ui/Icon.svelte';
	import type { ExpenseAccount } from './expenseAccounts';
	import type { ExpenseFields } from './expenseForm';
	import type { Expense } from './expenses';
	import ExpenseRow from './ExpenseRow.svelte';

	let {
		expenses,
		accounts,
		uncategorizedTab,
		hasMore,
		editingId,
		fadingId,
		editable,
		busy,
		onedit,
		oncancel,
		onsave,
		oncategorize,
		onchangecategory,
		onremove,
		onloadmore
	}: {
		expenses: Expense[];
		accounts: ExpenseAccount[];
		uncategorizedTab: boolean;
		hasMore: boolean;
		editingId: number | null;
		fadingId: number | null;
		editable: boolean;
		busy: boolean;
		onedit: (id: number) => void;
		oncancel: () => void;
		onsave: (id: number, fields: ExpenseFields) => Promise<Partial<Record<keyof ExpenseFields, string>> | undefined>;
		oncategorize: (expense: Expense, category: SpendingCategory) => void;
		onchangecategory: (expense: Expense, category: SpendingCategory) => void;
		onremove: (id: number) => void;
		onloadmore: () => void;
	} = $props();
</script>

<div class="overflow-hidden rounded-2xl border border-vault-card-bd bg-vault-card">
	{#if expenses.length > 0}
		<div
			class="hidden gap-3 border-b border-vault-card-bd px-[26px] py-3 lg:grid"
			style="grid-template-columns: 1fr 120px 130px 100px 70px;"
		>
			<span class="eyebrow text-vault-muted">Merchant</span>
			<span class="eyebrow text-vault-muted">Account</span>
			<span class="eyebrow text-vault-muted">Category</span>
			<span class="eyebrow text-right text-vault-muted">Amount</span>
			<span></span>
		</div>
		{#each expenses as expense, i (expense.id)}
			<ExpenseRow
				{expense}
				{accounts}
				first={i === 0}
				editing={editingId === expense.id}
				fading={fadingId === expense.id}
				{editable}
				{busy}
				onedit={() => onedit(expense.id)}
				{oncancel}
				onsave={(fields) => onsave(expense.id, fields)}
				oncategorize={(category) => oncategorize(expense, category)}
				onchangecategory={(category) => onchangecategory(expense, category)}
				onremove={() => onremove(expense.id)}
			/>
		{/each}
	{:else}
		<div class="flex flex-col items-center justify-center gap-3 px-[26px] py-14 text-center">
			<div class="flex size-11 items-center justify-center rounded-[10px] bg-vault-muted/12">
				<Icon name="banknotes" class="size-5 text-vault-muted" />
			</div>
			<div>
				{#if uncategorizedTab}
					<div class="font-display text-[18px] font-light text-vault-text">All caught up</div>
					<div class="mt-1 text-[12px] text-vault-textsub">No uncategorized expenses.</div>
				{:else}
					<div class="font-display text-[18px] font-light text-vault-text">No expenses yet</div>
					<div class="mt-1 text-[12px] text-vault-textsub">Add one above to start tracking.</div>
				{/if}
			</div>
		</div>
	{/if}
</div>

{#if hasMore}
	<div class="flex justify-center py-5">
		<Button variant="ghost" onclick={onloadmore} disabled={!editable || busy}>Load more</Button>
	</div>
{/if}
