<script lang="ts">
	import { tick } from 'svelte';
	import { attempt } from '../app/fileActions';
	import { getSession } from '../app/sessionContext';
	import Button from '../ui/Button.svelte';
	import IconButton from '../ui/IconButton.svelte';
	import Modal from '../ui/Modal.svelte';
	import TextField from '../ui/TextField.svelte';
	import { sortable } from '../ui/sortable';
	import { addVision, checkVisionText, removeVision, reorderVisions, updateVision, type Vision } from './visions';

	// One list of the unlocked Rich Life Vision card: a category's visions, or the uncategorized ones (categoryId null).
	let {
		categoryId,
		visions,
		editable,
		busy = $bindable(),
		editingId = $bindable(),
		editText = $bindable(),
		addingTo = $bindable(),
		draft = $bindable(),
		onchange
	}: {
		categoryId: number | null;
		visions: Vision[];
		editable: boolean;
		/** Shared by the whole card: one write at a time. */
		busy: boolean;
		/** The vision being edited, in any list, and its text. */
		editingId: number | null;
		editText: string;
		/** The list whose add input is open (its category id as a string, or `uncategorized`); one at a time. */
		addingTo: string | null;
		/** The new vision's text, shared by every list's add input. */
		draft: string;
		onchange: () => Promise<void>;
	} = $props();

	const db = getSession().pinnedDb();
	const key = $derived(categoryId === null ? 'uncategorized' : String(categoryId));
	const ids = $derived(visions.map((v) => v.id));
	const disabled = $derived(!editable || busy);

	let listEl = $state<HTMLElement>();
	let addButton = $state<HTMLButtonElement | null>(null);
	let addInput = $state<HTMLInputElement>();

	let editError = $state<string>();
	let addError = $state<string>();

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
			await attempt(() => reorderVisions(db, categoryId, orderedIds));
			await onchange();
		});
	}

	async function focusEditButton(id: number) {
		await tick();
		listEl?.querySelector<HTMLElement>(`[data-vision-id="${id}"] button[aria-label="Edit vision"]`)?.focus();
	}

	async function focusAddControl() {
		await tick();
		(addButton ?? addInput)?.focus();
	}

	function startEdit(vision: Vision) {
		editingId = vision.id;
		editText = vision.text;
		editError = undefined;
	}

	function cancelEdit() {
		const id = editingId;
		editingId = null;
		editError = undefined;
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
			editError = undefined;
			const check = checkVisionText(editText, 'vision');
			if (!check.ok) {
				editError = check.message;
				return;
			}
			let saved = false;
			await attempt(async () => {
				await updateVision(db, id, check.value);
				saved = true;
			});
			if (saved) {
				editingId = null;
				closed = true;
			}
			await onchange();
		});
		if (closed) await focusEditButton(id);
	}

	async function openAdd() {
		addingTo = key;
		addError = undefined;
		await tick();
		addInput?.focus();
	}

	function closeAdd() {
		addingTo = null;
		addError = undefined;
		void focusAddControl();
	}

	function onAddKey(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			void submitAdd();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			closeAdd();
		}
	}

	async function submitAdd() {
		let added = false;
		await run(async () => {
			addError = undefined;
			const check = checkVisionText(draft, 'vision');
			if (!check.ok) {
				addError = check.message;
				return;
			}
			await attempt(async () => {
				await addVision(db, categoryId, check.value);
				added = true;
			});
			// The old app cleared the text and closed the add input after an add (reference §3.1, §6 item 38).
			if (added) {
				draft = '';
				addingTo = null;
			}
			await onchange();
		});
		if (added) await focusAddControl();
	}

	function confirmRemove(id: number) {
		removingId = id;
		confirmingRemove = true;
	}

	async function onRemove() {
		const id = removingId;
		if (id === null) return;
		const index = visions.findIndex((v) => v.id === id);
		const neighbour = (visions[index + 1] ?? visions[index - 1])?.id;
		let removed = false;
		await run(async () => {
			await attempt(async () => {
				await removeVision(db, id);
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
			const button =
				neighbour === undefined
					? null
					: listEl?.querySelector<HTMLElement>(`[data-vision-id="${neighbour}"] button[aria-label="Edit vision"]`);
			if (button) button.focus();
			else await focusAddControl();
		}
	}
</script>

<ul
	bind:this={listEl}
	class="space-y-1"
	use:sortable={{ ids, handle: '.drag-handle', disabled: !editable, onreorder: onReorder }}
>
	{#each visions as vision (vision.id)}
		<li data-vision-id={vision.id} class="flex items-center gap-2">
			{#if editingId === vision.id}
				<div class="flex flex-1 items-start gap-2">
					<div class="min-w-0 flex-1">
						<TextField
							size="sm"
							ariaLabel="Vision text"
							autofocus
							bind:value={editText}
							error={editError}
							onkeydown={onEditKey}
							disabled={!editable}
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
				<span class="flex-1 text-[12px] text-vault-textsub">{vision.text}</span>
				<div class="flex items-center gap-0.5">
					<IconButton icon="pencil" label="Edit vision" onclick={() => startEdit(vision)} {disabled} />
					<IconButton icon="trash" label="Remove vision" onclick={() => confirmRemove(vision.id)} {disabled} />
				</div>
			{/if}
		</li>
	{/each}
</ul>

{#if addingTo === key}
	<div class="mt-1.5 flex items-start gap-2">
		<div class="flex-1">
			<TextField
				id="new-vision-{key}"
				size="sm"
				ariaLabel="New vision"
				placeholder="Add a vision..."
				bind:value={draft}
				bind:inputRef={addInput}
				error={addError}
				onkeydown={onAddKey}
				disabled={!editable}
			/>
		</div>
		<IconButton icon="plus" label="Add vision" onclick={submitAdd} {disabled} />
	</div>
{:else}
	<button
		bind:this={addButton}
		type="button"
		onclick={openAdd}
		disabled={!editable}
		class="mt-1 w-full py-1 text-left text-[12px] text-vault-muted hover:text-vault-textsub disabled:cursor-not-allowed disabled:opacity-50"
	>
		+ Add a vision...
	</button>
{/if}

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
