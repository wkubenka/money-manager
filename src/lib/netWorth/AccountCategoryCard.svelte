<script lang="ts">
	import { tick } from 'svelte';
	import { attempt } from '../app/fileActions';
	import { noteLocalEdit } from '../app/localEdits';
	import { getSession } from '../app/sessionContext';
	import { rawDollars } from '../format/money';
	import Button from '../ui/Button.svelte';
	import IconButton from '../ui/IconButton.svelte';
	import Modal from '../ui/Modal.svelte';
	import TextField from '../ui/TextField.svelte';
	import { ACCOUNT_CATEGORY, type AccountCategory } from './accountCategory';
	import {
		accountEditFields,
		EMPTY_ACCOUNT_FIELDS,
		validateAccountEdit,
		validateNewAccount,
		type AccountFields
	} from './accountForm';
	import { addAccount, removeAccount, updateAccount, type Account } from './accounts';
	import { categoryTotals, categoryTotalText, debtMetaText } from './netWorthMath';

	let {
		category,
		accounts,
		editable,
		onchange
	}: {
		category: AccountCategory;
		accounts: Account[];
		editable: boolean;
		onchange: () => Promise<void>;
	} = $props();

	const db = getSession().pinnedDb();
	const meta = $derived(ACCOUNT_CATEGORY[category]);
	const isDebt = $derived(category === 'debt');
	const total = $derived(categoryTotals(accounts)[category]);

	let busy = $state(false);
	const disabled = $derived(!editable || busy);
	// Inputs stay enabled during a write so the field being typed in keeps focus.
	const inputsDisabled = $derived(!editable);

	type Errors = Partial<Record<keyof AccountFields, string>>;

	let editingId = $state<number | null>(null);
	let editFields = $state<AccountFields>({ ...EMPTY_ACCOUNT_FIELDS });
	let editErrors = $state<Errors>({});
	const editing = $derived(accounts.find((a) => a.id === editingId));

	let addFields = $state<AccountFields>({ ...EMPTY_ACCOUNT_FIELDS });
	let addErrors = $state<Errors>({});
	let nameInput = $state<HTMLInputElement>();
	let cardEl = $state<HTMLElement>();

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

	function startEdit(account: Account) {
		editingId = account.id;
		editFields = accountEditFields(account);
		editErrors = {};
	}

	async function focusEditButton(id: number) {
		await tick();
		cardEl?.querySelector<HTMLElement>(`[data-account-id="${id}"] button[aria-label="Edit account"]`)?.focus();
	}

	async function focusAfterRemove(id: number | undefined) {
		await tick();
		if (id !== undefined) {
			const button = cardEl?.querySelector<HTMLElement>(`[data-account-id="${id}"] button[aria-label="Edit account"]`);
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
		const account = editing;
		if (!account) return;
		let closed = false;
		await run(async () => {
			editErrors = {};
			const result = validateAccountEdit(account, editFields);
			if (!result.ok) {
				editErrors = result.errors;
				return;
			}
			let saved = false;
			await attempt(async () => {
				await updateAccount(db, account.id, result.values);
				saved = true;
			});
			if (saved) {
				editingId = null;
				closed = true;
			}
			await onchange();
		});
		if (closed) await focusEditButton(account.id);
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
			const result = validateNewAccount(category, addFields);
			if (!result.ok) {
				addErrors = result.errors;
				return;
			}
			await attempt(async () => {
				await addAccount(db, result.values);
				added = true;
			});
			if (added) {
				addFields = { ...EMPTY_ACCOUNT_FIELDS };
				noteLocalEdit();
			}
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
		const index = accounts.findIndex((a) => a.id === id);
		const neighbour = (accounts[index + 1] ?? accounts[index - 1])?.id;
		let removed = false;
		await run(async () => {
			await attempt(async () => {
				await removeAccount(db, id);
				removed = true;
			});
			if (removed) noteLocalEdit();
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

<div bind:this={cardEl} class="rounded-2xl border border-vault-card-bd bg-vault-card px-6 py-5">
	<div class="mb-3.5 flex items-center justify-between">
		<div class="flex items-center gap-2.5">
			<span class="size-2 rounded-[2px]" style="background: {meta.color};"></span>
			<div>
				<div class="font-display text-[16px] font-normal text-vault-text">{meta.label}</div>
				<div class="text-[10px] text-vault-muted">{meta.description}</div>
			</div>
		</div>
		<span
			class="font-display text-[18px] font-light {isDebt && total > 0 ? 'text-vault-red' : 'text-vault-text'}"
		>
			{categoryTotalText(category, total)}
		</span>
	</div>

	{#each accounts as account, i (account.id)}
		{@const debtMeta = isDebt ? debtMetaText(account) : null}
		<div data-account-id={account.id} class="group flex items-center justify-between gap-2 py-2.5 {i > 0 ? 'border-t border-vault-card-bd' : ''}">
			{#if editingId === account.id}
				<div class="flex flex-1 flex-wrap items-start gap-2">
					{#if account.isEmergencyFund}
						<span class="min-w-0 flex-1 truncate py-1 text-[13px] text-vault-text">{account.name}</span>
					{:else}
						<div class="min-w-0 flex-1">
							<TextField
								size="sm"
								ariaLabel="Account name"
								autofocus
								bind:value={editFields.name}
								error={editErrors.name}
								onkeydown={onEditKey}
								disabled={inputsDisabled}
							/>
						</div>
					{/if}
					<div class="w-28">
						<TextField
							size="sm"
							ariaLabel="Account balance"
							autofocus={account.isEmergencyFund}
							prefix="$"
							inputmode="decimal"
							bind:value={editFields.balance}
							error={editErrors.balance}
							onkeydown={onEditKey}
							disabled={inputsDisabled}
						/>
					</div>
					{#if isDebt}
						<div class="w-20">
							<TextField
								size="sm"
								ariaLabel="Account APR"
								placeholder="APR"
								suffix="%"
								inputmode="decimal"
								bind:value={editFields.interestRate}
								error={editErrors.interestRate}
								onkeydown={onEditKey}
								disabled={inputsDisabled}
							/>
						</div>
						<div class="w-24">
							<TextField
								size="sm"
								ariaLabel="Account minimum payment"
								placeholder="Min"
								prefix="$"
								inputmode="decimal"
								bind:value={editFields.minimumPayment}
								error={editErrors.minimumPayment}
								onkeydown={onEditKey}
								disabled={inputsDisabled}
							/>
						</div>
					{/if}
					<Button size="xs" variant="primary" onclick={saveEdit} {disabled}>Save</Button>
					<Button size="xs" variant="ghost" onclick={cancelEdit}>Cancel</Button>
				</div>
			{:else}
				<div class="min-w-0 flex-1">
					<div class="flex items-center gap-2">
						<span class="truncate text-[13px] text-vault-text">{account.name}</span>
						{#if account.isEmergencyFund}
							<span
								class="rounded-full border border-vault-accent/35 bg-vault-accent/15 px-1.5 py-0.5 text-[9px] tracking-[0.04em] text-vault-accent"
							>
								Emergency Fund
							</span>
						{/if}
					</div>
					{#if debtMeta}
						<div class="text-[10px] text-vault-muted">{debtMeta}</div>
					{/if}
				</div>
				<div class="flex items-center gap-1">
					<span class="text-[13px] font-medium {isDebt ? 'text-vault-red' : 'text-vault-text'}">
						{rawDollars(account.balance)}
					</span>
					<div
						class="flex items-center gap-0.5 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100"
					>
						<IconButton icon="pencil" label="Edit account" onclick={() => startEdit(account)} {disabled} />
						{#if account.isEmergencyFund}
							<div class="size-7" aria-hidden="true"></div>
						{:else}
							<IconButton icon="trash" label="Remove account" onclick={() => confirmRemove(account.id)} {disabled} />
						{/if}
					</div>
				</div>
			{/if}
		</div>
	{/each}

	<div class="mt-3 flex flex-wrap items-start gap-2 border-t border-vault-card-bd pt-3">
		<div class="min-w-0 flex-1">
			<TextField
				id="new-account-name-{category}"
				size="sm"
				ariaLabel="New account name"
				placeholder="Add {meta.label.toLowerCase()} account"
				bind:value={addFields.name}
				bind:inputRef={nameInput}
				error={addErrors.name}
				onkeydown={onAddKey}
				disabled={inputsDisabled}
			/>
		</div>
		<div class="w-28">
			<TextField
				size="sm"
				ariaLabel="New account balance"
				prefix="$"
				placeholder="Balance"
				inputmode="decimal"
				bind:value={addFields.balance}
				error={addErrors.balance}
				onkeydown={onAddKey}
				disabled={inputsDisabled}
			/>
		</div>
		{#if isDebt}
			<div class="w-20">
				<TextField
					size="sm"
					ariaLabel="New account APR"
					placeholder="APR"
					suffix="%"
					inputmode="decimal"
					bind:value={addFields.interestRate}
					error={addErrors.interestRate}
					onkeydown={onAddKey}
					disabled={inputsDisabled}
				/>
			</div>
			<div class="w-24">
				<TextField
					size="sm"
					ariaLabel="New account minimum payment"
					prefix="$"
					placeholder="Min"
					inputmode="decimal"
					bind:value={addFields.minimumPayment}
					error={addErrors.minimumPayment}
					onkeydown={onAddKey}
					disabled={inputsDisabled}
				/>
			</div>
		{/if}
		<IconButton icon="plus" label="Add account" onclick={submitAdd} {disabled} />
	</div>
</div>

<Modal
	bind:open={confirmingRemove}
	eyebrow="Remove account"
	title="Remove this account?"
	description="This action cannot be undone."
>
	{#snippet actions()}
		<Button variant="ghost" onclick={() => (confirmingRemove = false)} disabled={busy}>Cancel</Button>
		<Button variant="danger" onclick={onRemove} disabled={!editable || busy}>Remove</Button>
	{/snippet}
</Modal>
