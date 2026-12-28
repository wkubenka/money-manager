<script lang="ts">
	import { attempt } from '../app/fileActions';
	import type { Db } from '../db/types';
	import { localToday } from '../format/dates';
	import Button from '../ui/Button.svelte';
	import Modal from '../ui/Modal.svelte';
	import { shouldFillCategory } from './expenseForm';
	import { latestCategoryForMerchant } from './expenses';
	import { recurringTotalText } from './expensesView';
	import { addRecurring, removeRecurring, updateRecurring, type RecurringExpense } from './recurring';
	import { EMPTY_RECURRING, validateRecurring, type RecurringFields } from './recurringForm';
	import RecurringInputs from './RecurringInputs.svelte';
	import RecurringRow from './RecurringRow.svelte';

	let {
		open = $bindable(),
		db,
		accountId,
		accountName,
		items,
		editable,
		onchanged
	}: {
		open: boolean;
		db: Db;
		accountId: number;
		accountName: string;
		items: RecurringExpense[];
		editable: boolean;
		/** Reloads the page, and `items` with it. */
		onchanged: () => Promise<void>;
	} = $props();

	let fields = $state<RecurringFields>({ ...EMPTY_RECURRING });
	let errors = $state<Partial<Record<keyof RecurringFields, string>>>({});
	/** The one row being edited or removed. */
	let active = $state<{ id: number; mode: 'edit' | 'remove' } | null>(null);
	let busy = $state(false);

	/** However the window closes, it opens clean the next time. */
	function reset() {
		fields = { ...EMPTY_RECURRING };
		errors = {};
		active = null;
	}

	/** Escape leaves a row's edit or removal first, wherever the focus is; the next one closes the window. */
	function leaveRow(): boolean {
		if (!active) return false;
		active = null;
		return true;
	}

	/** Runs one write and reloads. True if it worked; an error is shown. */
	async function write(action: () => Promise<unknown>): Promise<boolean> {
		if (busy || !editable) return false;
		busy = true;
		try {
			let done = false;
			await attempt(async () => {
				await action();
				done = true;
			});
			await onchanged();
			return done;
		} finally {
			busy = false;
		}
	}

	async function add(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !editable) return;
		const result = validateRecurring(fields);
		errors = result.ok ? {} : result.errors;
		if (!result.ok) return;
		if (await write(() => addRecurring(db, accountId, result.values, localToday()))) fields = { ...EMPTY_RECURRING };
	}

	async function save(id: number, edited: RecurringFields) {
		const result = validateRecurring(edited);
		if (!result.ok) return result.errors;
		if (await write(() => updateRecurring(db, id, result.values, localToday()))) active = null;
	}

	async function remove(id: number) {
		if (await write(() => removeRecurring(db, id))) active = null;
	}

	/** As in the Add expense form: leaving the merchant fills the category from its latest categorized expense. */
	async function onMerchantBlur() {
		if (!shouldFillCategory(fields)) return;
		const merchant = fields.merchant.trim();
		let category = null;
		await attempt(async () => {
			category = await latestCategoryForMerchant(db, merchant);
		});
		if (category && fields.category === '' && fields.merchant.trim() === merchant) fields.category = category;
	}
</script>

<Modal bind:open eyebrow="Recurring" title={accountName} description={recurringTotalText(items)} size="wide" onescape={leaveRow} onclose={reset}>
	{#snippet children()}
		<div class="mt-5 flex flex-col gap-4">
			{#if items.length === 0}
				<p class="text-[13px] text-vault-muted">No recurring expenses yet.</p>
			{:else}
				<ul class="rounded-xl border border-vault-card-bd">
					{#each items as item (item.id)}
						<RecurringRow
							{item}
							mode={active?.id === item.id ? active.mode : 'show'}
							{editable}
							{busy}
							onedit={() => (active = { id: item.id, mode: 'edit' })}
							onsave={(edited) => save(item.id, edited)}
							onaskremove={() => (active = { id: item.id, mode: 'remove' })}
							onremove={() => remove(item.id)}
							oncancel={() => (active = null)}
						/>
					{/each}
				</ul>
			{/if}

			<form onsubmit={add} class="flex items-start gap-2" aria-label="Add a recurring expense">
				<RecurringInputs bind:fields {errors} {editable} onmerchantblur={onMerchantBlur} />
				<div class="shrink-0">
					<Button type="submit" size="sm" variant="primary" disabled={!editable || busy}>Add</Button>
				</div>
			</form>

			<p class="text-[12px] text-vault-muted">Added to this account automatically on their day each month.</p>
		</div>
	{/snippet}
	{#snippet actions()}
		<Button
			variant="ghost"
			onclick={() => {
				open = false;
				reset();
			}}
		>
			Close
		</Button>
	{/snippet}
</Modal>
