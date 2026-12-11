<script lang="ts">
	import { tick } from 'svelte';
	import { attempt } from '../app/fileActions';
	import { getSession } from '../app/sessionContext';
	import Button from '../ui/Button.svelte';
	import IconButton from '../ui/IconButton.svelte';
	import Modal from '../ui/Modal.svelte';
	import TextField from '../ui/TextField.svelte';
	import { sortable } from '../ui/sortable';
	import VisionList from './VisionList.svelte';
	import {
		addCategory,
		checkVisionText,
		removeCategory,
		renameCategory,
		reorderCategories,
		type VisionBoard,
		type VisionCategory
	} from './visions';

	let {
		board,
		editable,
		onchange
	}: {
		board: VisionBoard;
		editable: boolean;
		onchange: () => Promise<void>;
	} = $props();

	const db = getSession().pinnedDb();
	const categoryIds = $derived(board.categories.map((c) => c.id));
	const hasCategories = $derived(board.categories.length > 0);

	// The lock is local and starts locked; edit mode shows only while the file can be edited.
	let unlocked = $state(false);
	const editing = $derived(unlocked && editable);

	let busy = $state(false);
	const disabled = $derived(!editable || busy);
	let cardEl = $state<HTMLElement>();
	let categoryInput = $state<HTMLInputElement>();

	// Shared by every vision list: one vision edit, one open add input, one draft.
	let editingVisionId = $state<number | null>(null);
	let editingVisionText = $state('');
	let addingTo = $state<string | null>(null);
	let draft = $state('');

	let renamingId = $state<number | null>(null);
	let renameText = $state('');
	let renameError = $state<string>();

	let newCategoryName = $state('');
	let addCategoryError = $state<string>();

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
			await attempt(() => reorderCategories(db, orderedIds));
			await onchange();
		});
	}

	function editButton(id: number) {
		return cardEl?.querySelector<HTMLElement>(`[data-category-id="${id}"] button[aria-label="Edit category"]`);
	}

	async function focusEditButton(id: number) {
		await tick();
		editButton(id)?.focus();
	}

	function startRename(category: VisionCategory) {
		renamingId = category.id;
		renameText = category.name;
		renameError = undefined;
	}

	function cancelRename() {
		const id = renamingId;
		renamingId = null;
		renameError = undefined;
		if (id !== null) void focusEditButton(id);
	}

	function onRenameKey(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			void saveRename();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			cancelRename();
		}
	}

	async function saveRename() {
		const id = renamingId;
		if (id === null) return;
		let closed = false;
		await run(async () => {
			renameError = undefined;
			const check = checkVisionText(renameText, 'category');
			if (!check.ok) {
				renameError = check.message;
				return;
			}
			let saved = false;
			await attempt(async () => {
				await renameCategory(db, id, check.value);
				saved = true;
			});
			if (saved) {
				renamingId = null;
				closed = true;
			}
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
			addCategoryError = undefined;
			const check = checkVisionText(newCategoryName, 'category');
			if (!check.ok) {
				addCategoryError = check.message;
				return;
			}
			await attempt(async () => {
				await addCategory(db, check.value);
				added = true;
			});
			if (added) newCategoryName = '';
			await onchange();
		});
		if (added) {
			await tick();
			categoryInput?.focus();
		}
	}

	function confirmRemove(id: number) {
		removingId = id;
		confirmingRemove = true;
	}

	async function onRemove() {
		const id = removingId;
		if (id === null) return;
		const index = board.categories.findIndex((c) => c.id === id);
		const neighbour = (board.categories[index + 1] ?? board.categories[index - 1])?.id;
		let removed = false;
		await run(async () => {
			await attempt(async () => {
				await removeCategory(db, id);
				removed = true;
			});
			confirmingRemove = false;
			await onchange();
		});
		if (removed) {
			// Let the dialog finish returning focus, then land on a control that still exists.
			await tick();
			await new Promise((resolve) => setTimeout(resolve, 0));
			await tick();
			const button = neighbour === undefined ? null : editButton(neighbour);
			if (button) button.focus();
			else categoryInput?.focus();
		}
	}
</script>

{#snippet readVision(text: string)}
	<div class="mb-1.5 flex items-start gap-2">
		<span class="mt-px flex-shrink-0 text-[12px] text-vault-card-bd">—</span>
		<span class="text-[12px] leading-[1.5] text-vault-textsub">{text}</span>
	</div>
{/snippet}

<div bind:this={cardEl} class="rounded-xl border border-vault-card-bd bg-vault-card px-[26px] py-[22px]">
	<div class="mb-1 flex items-start justify-between">
		<div class="eyebrow">Rich Life Vision</div>
		<IconButton
			icon={editing ? 'lock-open' : 'lock-closed'}
			label={editing ? 'Lock list' : 'Unlock list'}
			onclick={() => (unlocked = !editing)}
			disabled={!editable}
		/>
	</div>
	<div class="mb-[18px] font-serif text-[14px] font-light text-vault-textsub italic">What you're building toward</div>

	{#if !editing}
		{#if hasCategories}
			<div class="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
				{#each board.categories as category (category.id)}
					<div>
						<div class="mb-2.5 text-[10px] font-semibold tracking-[0.1em] text-vault-accent uppercase">
							{category.name}
						</div>
						{#each category.visions as vision (vision.id)}
							{@render readVision(vision.text)}
						{/each}
					</div>
				{/each}
			</div>
		{/if}
		{#if board.uncategorized.length > 0}
			<div class={hasCategories ? 'mt-5' : ''}>
				{#if hasCategories}
					<div class="mb-2.5 text-[10px] font-semibold tracking-[0.14em] text-vault-muted uppercase">Uncategorized</div>
				{/if}
				{#each board.uncategorized as vision (vision.id)}
					{@render readVision(vision.text)}
				{/each}
			</div>
		{/if}
		{#if !hasCategories && board.uncategorized.length === 0}
			<div class="text-[12px] text-vault-muted italic">Unlock to add categories and visions.</div>
		{/if}
	{:else}
		<div
			class="space-y-3"
			use:sortable={{ ids: categoryIds, handle: '.category-drag-handle', disabled: !editable, onreorder: onReorder }}
		>
			{#each board.categories as category (category.id)}
				<div data-category-id={category.id}>
					<div class="mb-1.5 flex items-center gap-2">
						{#if renamingId === category.id}
							<div class="flex flex-1 items-start gap-2">
								<div class="min-w-0 flex-1">
									<TextField
										size="sm"
										ariaLabel="Category name"
										autofocus
										bind:value={renameText}
										error={renameError}
										onkeydown={onRenameKey}
										disabled={!editable}
									/>
								</div>
								<Button size="xs" variant="primary" onclick={saveRename} {disabled}>Save</Button>
								<Button size="xs" variant="ghost" onclick={cancelRename}>Cancel</Button>
							</div>
						{:else}
							<IconButton
								icon="bars-3"
								label="Drag to reorder"
								class="category-drag-handle cursor-grab touch-none active:cursor-grabbing"
								disabled={!editable}
							/>
							<span class="flex-1 text-[10px] font-semibold tracking-[0.1em] text-vault-accent uppercase">
								{category.name}
							</span>
							<div class="flex items-center gap-0.5">
								<IconButton icon="pencil" label="Edit category" onclick={() => startRename(category)} {disabled} />
								<IconButton
									icon="trash"
									label="Remove category"
									onclick={() => confirmRemove(category.id)}
									{disabled}
								/>
							</div>
						{/if}
					</div>
					<VisionList
						categoryId={category.id}
						visions={category.visions}
						{editable}
						bind:busy
						bind:editingId={editingVisionId}
						bind:editText={editingVisionText}
						bind:addingTo
						bind:draft
						{onchange}
					/>
				</div>
			{/each}
		</div>

		<div class={hasCategories ? 'mt-3' : ''}>
			{#if board.uncategorized.length > 0 && hasCategories}
				<div class="mb-1.5 text-[10px] font-semibold tracking-[0.14em] text-vault-muted uppercase">Uncategorized</div>
			{/if}
			<VisionList
				categoryId={null}
				visions={board.uncategorized}
				{editable}
				bind:busy
				bind:editingId={editingVisionId}
				bind:editText={editingVisionText}
				bind:addingTo
				bind:draft
				{onchange}
			/>
		</div>

		<div class="mt-4 flex items-start gap-2 border-t border-vault-card-bd pt-3">
			<div class="flex-1">
				<TextField
					size="sm"
					ariaLabel="New category name"
					placeholder="Add a category..."
					bind:value={newCategoryName}
					bind:inputRef={categoryInput}
					error={addCategoryError}
					onkeydown={onAddKey}
					disabled={!editable}
				/>
			</div>
			<IconButton icon="plus" label="Add category" onclick={submitAdd} {disabled} />
		</div>
	{/if}
</div>

<Modal
	bind:open={confirmingRemove}
	eyebrow="Remove category"
	title="Remove this category?"
	description="Visions in this category will become uncategorized."
>
	{#snippet actions()}
		<Button variant="ghost" onclick={() => (confirmingRemove = false)} disabled={busy}>Cancel</Button>
		<Button variant="danger" onclick={onRemove} disabled={!editable || busy}>Remove</Button>
	{/snippet}
</Modal>
