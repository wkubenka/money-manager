<script lang="ts">
	import { untrack } from 'svelte';
	import { attempt } from '../app/fileActions';
	import { getSession } from '../app/sessionContext';
	import type { Ymd } from '../format/dates';
	import { CATEGORY } from '../spending/category';
	import Button from '../ui/Button.svelte';
	import TextField from '../ui/TextField.svelte';
	import type { ExpenseAccount } from './expenseAccounts';
	import { addFieldsFor, fieldsAfterAdd, shouldFillCategory, validateExpense, type ExpenseFields } from './expenseForm';
	import type { ExpenseTab } from './expenseList';
	import { addExpense, latestCategoryForMerchant } from './expenses';

	let {
		accounts,
		tab,
		today,
		editable,
		onadded
	}: {
		accounts: ExpenseAccount[];
		tab: ExpenseTab;
		today: Ymd;
		editable: boolean;
		onadded: () => Promise<void>;
	} = $props();

	const db = getSession().pinnedDb();

	let fields = $state<ExpenseFields>({ accountId: '', date: '', merchant: '', category: '', amount: '' });
	let errors = $state<Partial<Record<keyof ExpenseFields, string>>>({});
	let busy = $state(false);

	const accountIds = $derived(accounts.map((a) => a.id));
	const disabled = $derived(!editable || busy);
	const selectClass =
		'w-full rounded-md border border-vault-input-bd bg-vault-input px-2 py-1 text-[13px] text-vault-text focus:border-vault-accent focus:outline-none disabled:opacity-50';

	/** The date the form filled in itself, to tell it from one the person chose. */
	let filledDate = '';

	// A tab change, a changed account list or a new day re-derives the account and fills in today's date.
	$effect(() => {
		const next = addFieldsFor(tab, untrack(() => fields), accountIds, today, filledDate);
		filledDate = today;
		untrack(() => {
			if (next.accountId !== fields.accountId) fields.accountId = next.accountId;
			if (next.date !== fields.date) fields.date = next.date;
		});
	});

	/** Leaving the merchant field fills the category from its latest categorized expense; it saves nothing. */
	async function onMerchantBlur() {
		if (!shouldFillCategory(fields)) return;
		const merchant = fields.merchant.trim();
		let category = null;
		await attempt(async () => {
			category = await latestCategoryForMerchant(db, merchant);
		});
		if (category && fields.category === '' && fields.merchant.trim() === merchant) fields.category = category;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !editable) return;
		busy = true;
		try {
			errors = {};
			const result = validateExpense(fields, accountIds);
			if (!result.ok) {
				errors = result.errors;
				return;
			}
			let added = false;
			await attempt(async () => {
				await addExpense(db, result.values);
				added = true;
			});
			if (added) fields = fieldsAfterAdd(fields);
			await onadded();
		} finally {
			busy = false;
		}
	}
</script>

<div class="mb-3 rounded-2xl border border-vault-card-bd bg-vault-card px-[18px] py-3.5">
	<div class="eyebrow mb-2.5">Add expense</div>
	<form onsubmit={submit} class="grid grid-cols-2 items-start gap-2 sm:grid-cols-3 lg:flex">
		{#if tab.kind !== 'account'}
			<div class="min-w-0 lg:flex-1">
				<select
					aria-label="Account"
					bind:value={fields.accountId}
					disabled={!editable}
					aria-invalid={errors.accountId ? true : undefined}
					aria-describedby={errors.accountId ? 'add-expense-accountId-error' : undefined}
					class={selectClass}
				>
					<option value="">Account</option>
					{#each accounts as account (account.id)}
						<option value={String(account.id)}>{account.name}</option>
					{/each}
				</select>
				{#if errors.accountId}<p id="add-expense-accountId-error" class="mt-1 text-[12px] text-vault-red">{errors.accountId}</p>{/if}
			</div>
		{/if}
		<div class="min-w-0 lg:flex-1">
			<TextField
				size="sm"
				type="date"
				ariaLabel="Date"
				bind:value={fields.date}
				error={errors.date}
				disabled={!editable}
			/>
		</div>
		<div class="min-w-0 lg:flex-[2]">
			<TextField
				size="sm"
				ariaLabel="Merchant"
				placeholder="Merchant"
				bind:value={fields.merchant}
				error={errors.merchant}
				onblur={onMerchantBlur}
				disabled={!editable}
			/>
		</div>
		<div class="min-w-0 lg:flex-1">
			<select
				aria-label="Category"
				bind:value={fields.category}
				disabled={!editable}
				aria-invalid={errors.category ? true : undefined}
					aria-describedby={errors.category ? 'add-expense-category-error' : undefined}
				class={selectClass}
			>
				<option value="">Category</option>
				{#each Object.entries(CATEGORY) as [value, meta] (value)}
					<option {value}>{meta.label}</option>
				{/each}
			</select>
			{#if errors.category}<p id="add-expense-category-error" class="mt-1 text-[12px] text-vault-red">{errors.category}</p>{/if}
		</div>
		<div class="min-w-0 lg:flex-1">
			<TextField
				size="sm"
				ariaLabel="Amount"
				prefix="$"
				placeholder="0.00"
				inputmode="decimal"
				bind:value={fields.amount}
				error={errors.amount}
				disabled={!editable}
			/>
		</div>
		<div class="shrink-0">
			<Button type="submit" size="sm" variant="primary" {disabled}>Add</Button>
		</div>
	</form>
</div>
