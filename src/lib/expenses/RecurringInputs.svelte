<script lang="ts">
	import { CATEGORY } from '../spending/category';
	import TextField from '../ui/TextField.svelte';
	import { dayLabel } from './expensesView';
	import type { RecurringFields } from './recurringForm';

	let {
		fields = $bindable(),
		errors,
		editable,
		autofocus = false,
		onkeydown,
		onmerchantblur
	}: {
		fields: RecurringFields;
		errors: Partial<Record<keyof RecurringFields, string>>;
		editable: boolean;
		autofocus?: boolean;
		/** Keys pressed in the text fields. */
		onkeydown?: (event: KeyboardEvent) => void;
		onmerchantblur?: () => void;
	} = $props();

	const uid = $props.id();
	const days = Array.from({ length: 31 }, (_, i) => i + 1);
	const selectClass =
		'w-full rounded-md border border-vault-input-bd bg-vault-input px-2 py-1 text-[13px] text-vault-text focus:border-vault-accent focus:outline-none disabled:opacity-50';
</script>

<div class="w-20 shrink-0">
	<select
		aria-label="Day of the month"
		bind:value={fields.day}
		disabled={!editable}
		aria-invalid={errors.day ? true : undefined}
		aria-describedby={errors.day ? `${uid}-day-error` : undefined}
		class={selectClass}
	>
		<option value="">Day</option>
		{#each days as day (day)}
			<option value={String(day)}>{dayLabel(day)}</option>
		{/each}
	</select>
	{#if errors.day}<p id="{uid}-day-error" class="mt-1 text-[12px] text-vault-red">{errors.day}</p>{/if}
</div>
<div class="min-w-0 flex-[2]">
	<TextField
		size="sm"
		ariaLabel="Merchant"
		placeholder="Merchant"
		{autofocus}
		bind:value={fields.merchant}
		error={errors.merchant}
		{onkeydown}
		onblur={onmerchantblur}
		disabled={!editable}
	/>
</div>
<div class="min-w-0 flex-1">
	<select
		aria-label="Category"
		bind:value={fields.category}
		disabled={!editable}
		aria-invalid={errors.category ? true : undefined}
		aria-describedby={errors.category ? `${uid}-category-error` : undefined}
		class={selectClass}
	>
		<option value="">Category</option>
		{#each Object.entries(CATEGORY) as [value, meta] (value)}
			<option {value}>{meta.label}</option>
		{/each}
	</select>
	{#if errors.category}<p id="{uid}-category-error" class="mt-1 text-[12px] text-vault-red">{errors.category}</p>{/if}
</div>
<div class="min-w-0 flex-1">
	<TextField
		size="sm"
		ariaLabel="Amount"
		prefix="$"
		placeholder="0.00"
		inputmode="decimal"
		bind:value={fields.amount}
		error={errors.amount}
		{onkeydown}
		disabled={!editable}
	/>
</div>
