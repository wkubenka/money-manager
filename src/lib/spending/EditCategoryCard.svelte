<script lang="ts">
	import { tick } from 'svelte';
	import { attempt } from '../app/fileActions';
	import { getSession } from '../app/sessionContext';
	import { centsToInput, formatDollars, formatPercent } from '../format/money';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import IconButton from '../ui/IconButton.svelte';
	import Modal from '../ui/Modal.svelte';
	import TextField from '../ui/TextField.svelte';
	import { sortable } from '../ui/sortable';
	import { CATEGORY } from './category';
	import { validateItem, type ItemFields } from './planForm';
	import { fixedCostsMiscellaneous, type CategorySummary } from './planMath';
	import { addItem, MAX_ITEMS_PER_CATEGORY, removeItem, reorderItems, updateItem, type Plan } from './plans';

	let {
		plan,
		category,
		summary,
		editable,
		onchange
	}: {
		plan: Plan;
		category: 'fixed_costs' | 'investments' | 'savings';
		summary: CategorySummary;
		editable: boolean;
		onchange: () => Promise<void>;
	} = $props();

	const session = getSession();
	const meta = $derived(CATEGORY[category]);
	const items = $derived(plan.items.filter((i) => i.category === category));
	const ids = $derived(items.map((i) => i.id));
	const showMisc = $derived(category === 'fixed_costs' && plan.fixedCostsMiscPercent > 0);
	const canAdd = $derived(items.length < MAX_ITEMS_PER_CATEGORY);

	let busy = $state(false);
	const disabled = $derived(!editable || busy);
	// Inputs stay enabled during a write so the field being typed in keeps focus.
	const inputsDisabled = $derived(!editable);
	let cardEl = $state<HTMLElement>();

	let editingId = $state<number | null>(null);
	let editFields = $state<ItemFields>({ name: '', amount: '' });
	let editErrors = $state<Partial<Record<keyof ItemFields, string>>>({});

	let addFields = $state<ItemFields>({ name: '', amount: '' });
	let addErrors = $state<Partial<Record<keyof ItemFields, string>>>({});
	let nameInput = $state<HTMLInputElement>();

	let removingId = $state<number | null>(null);
	let confirmingRemove = $state(false);

	async function run(action: () => Promise<void>) {
		if (busy || !editable) return;
		busy = true;
		try {
			await action();
		} finally {
			busy = false;
		}
	}

	function onReorder(orderedIds: number[]) {
		return run(async () => {
			await attempt(() => reorderItems(session.db, plan.id, category, orderedIds));
			await onchange();
		});
	}

	function startEdit(id: number) {
		const item = items.find((i) => i.id === id);
		if (!item) return;
		editingId = id;
		editFields = { name: item.name, amount: centsToInput(item.amount) };
		editErrors = {};
	}

	async function focusEditButton(id: number) {
		await tick();
		cardEl?.querySelector<HTMLElement>(`[data-item-id="${id}"] button[aria-label="Edit item"]`)?.focus();
	}

	async function focusAfterRemove(id: number | undefined) {
		await tick();
		if (id !== undefined) {
			const button = cardEl?.querySelector<HTMLElement>(`[data-item-id="${id}"] button[aria-label="Edit item"]`);
			if (button) {
				button.focus();
				return;
			}
		}
		nameInput?.focus();
	}

	function cancelEdit() {
		const id = editingId;
		editingId = null;
		editErrors = {};
		if (id !== null) void focusEditButton(id);
	}

	function onEditKey(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			void saveEdit();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			cancelEdit();
		}
	}

	async function saveEdit() {
		const id = editingId;
		if (id === null) return;
		let closed = false;
		await run(async () => {
			editErrors = {};
			const result = validateItem(editFields);
			if (!result.ok) {
				editErrors = result.errors;
				return;
			}
			let saved = false;
			await attempt(async () => {
				await updateItem(session.db, id, result.values.name, result.values.amount);
				saved = true;
			});
			if (!saved) return;
			editingId = null;
			closed = true;
			await onchange();
		});
		if (closed) await focusEditButton(id);
	}

	function onAddKey(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			void submitAdd();
		}
	}

	async function submitAdd() {
		let added = false;
		await run(async () => {
			addErrors = {};
			const result = validateItem(addFields);
			if (!result.ok) {
				addErrors = result.errors;
				return;
			}
			let saved = false;
			await attempt(async () => {
				await addItem(session.db, plan.id, category, result.values.name, result.values.amount);
				saved = true;
			});
			if (!saved) return;
			addFields = { name: '', amount: '' };
			addErrors = {};
			added = true;
			await onchange();
		});
		if (added) {
			await tick();
			nameInput?.focus();
		}
	}

	function confirmRemove(id: number) {
		removingId = id;
		confirmingRemove = true;
	}

	async function onRemove() {
		const id = removingId;
		if (id === null) return;
		const index = items.findIndex((i) => i.id === id);
		const neighbour = (items[index + 1] ?? items[index - 1])?.id;
		let removed = false;
		await run(async () => {
			await attempt(async () => {
				await removeItem(session.db, id);
				removed = true;
			});
			if (!removed) return;
			confirmingRemove = false;
			await onchange();
		});
		if (removed) {
			// Let the dialog finish returning focus, then land on a control that still exists.
			await tick();
			await new Promise((resolve) => setTimeout(resolve, 0));
			await focusAfterRemove(neighbour);
		}
	}
</script>

<div bind:this={cardEl} class="rounded-2xl border border-vault-card-bd bg-vault-card px-[26px] py-5">
	<div class="mb-3.5 flex items-center gap-2.5">
		<span class="size-[7px] rounded-full" style="background: {meta.color};"></span>
		<span class="font-display text-[15px] font-normal text-vault-text">{meta.label}</span>
		<Badge tone={summary.healthy ? 'accent' : 'warm'}>{formatPercent(summary.percent)}%</Badge>
		<span class="text-[11px] text-vault-muted">ideal: {meta.idealLabel}</span>
	</div>

	{#if items.length > 0}
		<div
			class="flex flex-col"
			use:sortable={{ ids, handle: '.drag-handle', disabled: !editable, onreorder: onReorder }}
		>
			{#each items as item, i (item.id)}
				<div data-item-id={item.id} class="group flex items-center gap-2 py-2 {i > 0 ? 'border-t border-vault-card-bd' : ''}">
					{#if editingId === item.id}
						<div class="flex flex-1 flex-wrap items-start gap-2">
							<div class="min-w-0 flex-1">
								<TextField
									size="sm"
									ariaLabel="Item name"
									autofocus
									bind:value={editFields.name}
									error={editErrors.name}
									onkeydown={onEditKey}
									disabled={inputsDisabled}
								/>
							</div>
							<div class="w-28">
								<TextField
									size="sm"
									ariaLabel="Item amount"
									prefix="$"
									inputmode="decimal"
									bind:value={editFields.amount}
									error={editErrors.amount}
									onkeydown={onEditKey}
									disabled={inputsDisabled}
								/>
							</div>
							<Button size="xs" variant="primary" onclick={saveEdit} {disabled}>Save</Button>
							<Button size="xs" variant="ghost" onclick={cancelEdit}>Cancel</Button>
						</div>
					{:else}
						<IconButton
							icon="bars-3"
							label="Drag to reorder"
							class="drag-handle cursor-grab touch-none active:cursor-grabbing"
							disabled={!editable}
						/>
						<span class="flex-1 truncate text-[13px] text-vault-textsub">{item.name}</span>
						<span class="text-[13px] text-vault-text">{formatDollars(item.amount)}</span>
						<div
							class="flex items-center gap-0.5 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100"
						>
							<IconButton icon="pencil" label="Edit item" onclick={() => startEdit(item.id)} {disabled} />
							<IconButton icon="trash" label="Remove item" onclick={() => confirmRemove(item.id)} {disabled} />
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	{#if canAdd}
		<div class="mt-2 flex items-start gap-2 border-t border-vault-card-bd pt-3">
			<div class="flex-1">
				<TextField
					id="new-item-name-{category}"
					size="sm"
					ariaLabel="New item name"
					placeholder="Add {meta.label.toLowerCase()} item"
					bind:value={addFields.name}
					bind:inputRef={nameInput}
					error={addErrors.name}
					onkeydown={onAddKey}
					disabled={inputsDisabled}
				/>
			</div>
			<div class="w-32">
				<TextField
					size="sm"
					ariaLabel="New item amount"
					prefix="$"
					placeholder="0.00"
					inputmode="decimal"
					bind:value={addFields.amount}
					error={addErrors.amount}
					onkeydown={onAddKey}
					disabled={inputsDisabled}
				/>
			</div>
			<IconButton icon="plus" label="Add item" onclick={submitAdd} {disabled} />
		</div>
	{/if}

	<div class="mt-3 flex flex-col gap-1.5 border-t border-vault-card-bd pt-3">
		{#if showMisc}
			<div class="flex items-center justify-between text-[12px] italic text-vault-textsub">
				<span>Miscellaneous buffer ({plan.fixedCostsMiscPercent}%)</span>
				<span>{formatDollars(fixedCostsMiscellaneous(plan))}</span>
			</div>
		{/if}
		<div class="flex items-center justify-between">
			<span class="eyebrow" style="letter-spacing: 0.1em;">Subtotal</span>
			<span class="font-display text-[16px] font-normal text-vault-text">{formatDollars(summary.total)}</span>
		</div>
	</div>
</div>

<Modal
	bind:open={confirmingRemove}
	eyebrow="Remove item"
	title="Remove this item?"
	description="This action cannot be undone."
>
	{#snippet actions()}
		<Button variant="ghost" onclick={() => (confirmingRemove = false)} disabled={busy}>Cancel</Button>
		<Button variant="danger" onclick={onRemove} disabled={!editable || busy}>Remove</Button>
	{/snippet}
</Modal>
