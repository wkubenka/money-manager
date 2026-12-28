<script lang="ts">
	import { untrack } from 'svelte';
	import { rawDollars } from '../format/money';
	import { CATEGORY } from '../spending/category';
	import Button from '../ui/Button.svelte';
	import IconButton from '../ui/IconButton.svelte';
	import { dayLabel } from './expensesView';
	import type { RecurringExpense } from './recurring';
	import { EMPTY_RECURRING, recurringEditFields, type RecurringFields } from './recurringForm';
	import RecurringInputs from './RecurringInputs.svelte';

	type Errors = Partial<Record<keyof RecurringFields, string>>;

	let {
		item,
		mode,
		editable,
		busy,
		onedit,
		onsave,
		onaskremove,
		onremove,
		oncancel
	}: {
		item: RecurringExpense;
		mode: 'show' | 'edit' | 'remove';
		editable: boolean;
		busy: boolean;
		onedit: () => void;
		/** Resolves to the field errors when the edit is invalid, or nothing when it saved. */
		onsave: (fields: RecurringFields) => Promise<Errors | undefined>;
		onaskremove: () => void;
		onremove: () => void;
		/** Leaves edit or remove mode, changing nothing. */
		oncancel: () => void;
	} = $props();

	const disabled = $derived(!editable || busy);

	let fields = $state<RecurringFields>({ ...EMPTY_RECURRING });
	let errors = $state<Errors>({});
	// Only entering edit mode seeds the fields, so a reload with a new `item` object keeps what was typed.
	$effect(() => {
		if (mode === 'edit') {
			untrack(() => {
				fields = recurringEditFields(item);
				errors = {};
			});
		}
	});

	async function save() {
		errors = (await onsave(fields)) ?? {};
	}

	function onEditKey(event: KeyboardEvent) {
		if (event.key === 'Enter' && event.currentTarget instanceof HTMLInputElement) {
			event.preventDefault();
			void save();
		} else if (event.key === 'Escape') {
			// Stopped here, or the window around the row would close as well.
			event.preventDefault();
			event.stopPropagation();
			oncancel();
		}
	}
</script>

<li class="border-t border-vault-card-bd px-3.5 py-2 first:border-t-0">
	{#if mode === 'edit'}
		<div class="flex items-start gap-2">
			<RecurringInputs bind:fields {errors} {editable} autofocus onkeydown={onEditKey} />
			<div class="flex shrink-0 gap-2">
				<Button size="sm" variant="primary" onclick={save} {disabled}>Save</Button>
				<Button size="sm" variant="ghost" onclick={oncancel}>Cancel</Button>
			</div>
		</div>
	{:else if mode === 'remove'}
		<div class="flex items-center gap-2">
			<p class="min-w-0 flex-1 text-[13px] text-vault-text">
				Remove {item.merchant}? Expenses already added stay.
			</p>
			<Button size="sm" variant="ghost" onclick={oncancel}>Cancel</Button>
			<Button size="sm" variant="danger" onclick={onremove} {disabled}>Remove</Button>
		</div>
	{:else}
		<div class="grid items-center gap-3" style="grid-template-columns: 44px 1fr 110px 100px 64px;">
			<span class="text-[12px] text-vault-textsub">{dayLabel(item.day)}</span>
			<span class="truncate text-[13px] text-vault-text">{item.merchant}</span>
			<span class="truncate text-[12px]" style="color: {CATEGORY[item.category].color};">
				{CATEGORY[item.category].label}
			</span>
			<span class="text-right text-[13px] font-medium text-vault-text">{rawDollars(item.amount, 2)}</span>
			<div class="flex items-center justify-end gap-0.5">
				<IconButton icon="pencil" label="Edit {item.merchant}" onclick={onedit} {disabled} />
				<IconButton icon="trash" label="Remove {item.merchant}" onclick={onaskremove} {disabled} />
			</div>
		</div>
	{/if}
</li>
