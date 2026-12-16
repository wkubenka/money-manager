<script lang="ts">
	import { untrack } from 'svelte';
	import { DropdownMenu } from 'bits-ui';
	import { expenseDateLabel } from '../format/dates';
	import { formatCents } from '../format/money';
	import { CATEGORY, type SpendingCategory } from '../spending/category';
	import Button from '../ui/Button.svelte';
	import IconButton from '../ui/IconButton.svelte';
	import TextField from '../ui/TextField.svelte';
	import type { ExpenseAccount } from './expenseAccounts';
	import { expenseEditFields, type ExpenseFields } from './expenseForm';
	import type { Expense } from './expenses';
	import { avatarLetter } from './expensesView';

	type Errors = Partial<Record<keyof ExpenseFields, string>>;

	let {
		expense,
		accounts,
		first,
		editing,
		fading,
		editable,
		busy,
		onedit,
		oncancel,
		onsave,
		oncategorize,
		onchangecategory,
		onremove
	}: {
		expense: Expense;
		accounts: ExpenseAccount[];
		first: boolean;
		editing: boolean;
		/** True while an uncategorized row fades out after it was categorized on the Uncategorized tab. */
		fading: boolean;
		editable: boolean;
		busy: boolean;
		onedit: () => void;
		oncancel: () => void;
		/** Resolves to the field errors when the edit is invalid, or nothing when it saved. */
		onsave: (fields: ExpenseFields) => Promise<Errors | undefined>;
		oncategorize: (category: SpendingCategory) => void;
		onchangecategory: (category: SpendingCategory) => void;
		onremove: () => void;
	} = $props();

	const disabled = $derived(!editable || busy);
	const categories = Object.entries(CATEGORY) as [SpendingCategory, (typeof CATEGORY)[SpendingCategory]][];
	const color = $derived(expense.category ? CATEGORY[expense.category].color : '#9aad9e');
	const accountName = $derived(accounts.find((a) => a.id === expense.accountId)?.name ?? '');

	// The edit form's fields start from the expense each time the row enters edit mode.
	let fields = $state<ExpenseFields>({ accountId: '', date: '', merchant: '', category: '', amount: '' });
	let errors = $state<Errors>({});
	// Only the false-to-true change seeds the fields, so a reload with a new `expense` object keeps what was typed.
	$effect(() => {
		if (editing) {
			untrack(() => {
				fields = expenseEditFields(expense);
				errors = {};
			});
		}
	});

	const uid = $props.id();
	const selectClass =
		'w-full rounded-md border border-vault-input-bd bg-vault-input px-2 py-1 text-[13px] text-vault-text focus:border-vault-accent focus:outline-none disabled:opacity-50';
	const chip = (c: string) =>
		`background: color-mix(in srgb, ${c} 14%, transparent); color: ${c}; border: 1px solid color-mix(in srgb, ${c} 28%, transparent);`;
	const itemClass =
		'flex cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-[12px] text-vault-text outline-none data-[highlighted]:bg-vault-card-hov';

	async function save() {
		errors = (await onsave(fields)) ?? {};
	}

	function onEditKey(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			void save();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			oncancel();
		}
	}
</script>

<div
	data-expense-id={expense.id}
	class="group overflow-hidden transition-all duration-300 {first ? '' : 'border-t border-vault-card-bd'} {fading
		? 'max-h-0 border-transparent opacity-0'
		: 'max-h-96'}"
>
	{#if editing}
		<div class="grid grid-cols-2 gap-2 px-[26px] py-3 sm:grid-cols-3 lg:flex lg:items-start">
			<div class="min-w-0 lg:flex-1">
				<select
					aria-label="Account"
					bind:value={fields.accountId}
					disabled={!editable}
					aria-invalid={errors.accountId ? true : undefined}
					aria-describedby={errors.accountId ? `${uid}-accountId-error` : undefined}
					class={selectClass}
				>
					{#each accounts as account (account.id)}
						<option value={String(account.id)}>{account.name}</option>
					{/each}
				</select>
				{#if errors.accountId}<p id="{uid}-accountId-error" class="mt-1 text-[12px] text-vault-red">{errors.accountId}</p>{/if}
			</div>
			<div class="min-w-0 lg:flex-1">
				<TextField
					size="sm"
					type="date"
					ariaLabel="Date"
					bind:value={fields.date}
					error={errors.date}
					onkeydown={onEditKey}
					disabled={!editable}
				/>
			</div>
			<div class="min-w-0 lg:flex-[2]">
				<TextField
					size="sm"
					ariaLabel="Merchant"
					placeholder="Merchant"
					autofocus
					bind:value={fields.merchant}
					error={errors.merchant}
					onkeydown={onEditKey}
					disabled={!editable}
				/>
			</div>
			<div class="min-w-0 lg:flex-1">
				<select
					aria-label="Category"
					bind:value={fields.category}
					disabled={!editable}
					aria-invalid={errors.category ? true : undefined}
					aria-describedby={errors.category ? `${uid}-category-error` : undefined}
					class={selectClass}
				>
					{#each categories as [value, meta] (value)}
						<option {value}>{meta.label}</option>
					{/each}
				</select>
				{#if errors.category}<p id="{uid}-category-error" class="mt-1 text-[12px] text-vault-red">{errors.category}</p>{/if}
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
					onkeydown={onEditKey}
					disabled={!editable}
				/>
			</div>
			<div class="flex shrink-0 gap-2">
				<Button size="sm" variant="primary" onclick={save} {disabled}>Save</Button>
				<Button size="sm" variant="ghost" onclick={oncancel}>Cancel</Button>
			</div>
		</div>
	{:else if expense.category}
		<div
			class="grid items-center gap-3 px-[26px] py-[11px]"
			style="grid-template-columns: 1fr 120px 130px 100px 70px;"
		>
			<div class="flex min-w-0 items-center gap-2.5">
				<div
					class="flex size-8 shrink-0 items-center justify-center rounded-[7px]"
					style="background: color-mix(in srgb, {color} 14%, transparent);"
				>
					<span class="text-[12px] font-semibold" style="color: {color};">{avatarLetter(expense.merchant)}</span>
				</div>
				<div class="min-w-0">
					<div class="truncate text-[13px] text-vault-text">{expense.merchant}</div>
					<div class="text-[10px] text-vault-muted">{expenseDateLabel(expense.date)}</div>
				</div>
			</div>
			<span class="truncate text-[11px] text-vault-textsub">{accountName}</span>
			<div class="min-w-0">
				<DropdownMenu.Root>
					<DropdownMenu.Trigger
						{disabled}
						aria-label="Change category, {CATEGORY[expense.category].label}"
						class="cursor-pointer rounded-[5px] px-[9px] py-1 text-[10px] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
						style={chip(color)}
					>
						{CATEGORY[expense.category].label}
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal>
						<DropdownMenu.Content
							align="start"
							sideOffset={4}
							class="z-50 min-w-40 rounded-lg border border-vault-card-bd bg-vault-card p-1"
						>
							{#each categories as [value, meta] (value)}
								{#if value !== expense.category}
									<DropdownMenu.Item class={itemClass} onSelect={() => onchangecategory(value)}>
										<span class="size-2 rounded-[2px]" style="background: {meta.color};"></span>
										{meta.label}
									</DropdownMenu.Item>
								{/if}
							{/each}
						</DropdownMenu.Content>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>
			</div>
			<span class="text-right text-[13px] font-medium text-vault-text">${formatCents(expense.amount, 2)}</span>
			<div
				class="flex items-center justify-end gap-0.5 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100"
			>
				<IconButton icon="pencil" label="Edit expense" onclick={onedit} {disabled} />
				<IconButton icon="trash" label="Remove expense" onclick={onremove} {disabled} />
			</div>
		</div>
	{:else}
		<div class="flex flex-wrap items-center gap-3 px-[26px] py-[11px]">
			<div class="flex min-w-0 flex-1 items-center gap-2.5">
				<div
					class="flex size-8 shrink-0 items-center justify-center rounded-[7px]"
					style="background: color-mix(in srgb, var(--color-vault-warm) 14%, transparent);"
				>
					<span class="text-[12px] font-semibold text-vault-warm">{avatarLetter(expense.merchant)}</span>
				</div>
				<div class="min-w-0">
					<div class="flex items-center gap-2">
						<span class="truncate text-[13px] text-vault-text">{expense.merchant}</span>
						<span class="hidden truncate text-[10px] text-vault-muted sm:inline">{accountName}</span>
					</div>
					<div class="text-[10px] text-vault-muted">{expenseDateLabel(expense.date)}</div>
				</div>
			</div>
			<span class="shrink-0 text-[13px] font-medium text-vault-text">${formatCents(expense.amount, 2)}</span>
			<div class="flex shrink-0 flex-wrap gap-1">
				{#each categories as [value, meta] (value)}
					<button
						type="button"
						{disabled}
						aria-label="Categorize as {meta.label}"
						class="cursor-pointer rounded-[5px] px-[9px] py-1 text-[10px] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
						style={chip(meta.color)}
						onclick={() => oncategorize(value)}
					>
						{meta.label}
					</button>
				{/each}
			</div>
			<IconButton icon="trash" label="Remove expense" onclick={onremove} {disabled} />
		</div>
	{/if}
</div>
