<script lang="ts">
	import { tick } from 'svelte';
	import { liveQuery } from '$lib/app/liveQuery.svelte';
	import { attempt } from '$lib/app/fileActions';
	import { canEdit, getSession } from '$lib/app/sessionContext';
	import AccountHeader from '$lib/expenses/AccountHeader.svelte';
	import AddExpenseForm from '$lib/expenses/AddExpenseForm.svelte';
	import BulkCategorizeModal from '$lib/expenses/BulkCategorizeModal.svelte';
	import DeleteAccountModal from '$lib/expenses/DeleteAccountModal.svelte';
	import { addExpenseAccount, removeExpenseAccount, renameExpenseAccount } from '$lib/expenses/expenseAccounts';
	import ExpenseList from '$lib/expenses/ExpenseList.svelte';
	import { validateExpense, type ExpenseFields } from '$lib/expenses/expenseForm';
	import {
		categorizeUncategorized,
		removeExpense,
		setExpenseCategory,
		uncategorizedCountForMerchant,
		updateExpense,
		type Expense
	} from '$lib/expenses/expenses';
	import RecurringModal from '$lib/expenses/RecurringModal.svelte';
	import RemoveExpenseModal from '$lib/expenses/RemoveExpenseModal.svelte';
	import type { SpendingCategory } from '$lib/spending/category';
	import { PAGE_SIZE, type ExpenseTab } from '$lib/expenses/expenseList';
	import ExpenseTabs from '$lib/expenses/ExpenseTabs.svelte';
	import { needsCategorizingText, skippedAtImportText, tabItems } from '$lib/expenses/expensesView';
	import FirstAccountCard from '$lib/expenses/FirstAccountCard.svelte';
	import ImportModal from '$lib/expenses/ImportModal.svelte';
	import MonthSummaryCard from '$lib/expenses/MonthSummaryCard.svelte';
	import { loadExpensesPage } from '$lib/expenses/pageData';
	import { localToday, monthYearLabel } from '$lib/format/dates';
	import { nameError } from '$lib/forms/fields';
	import PageHeading from '$lib/ui/PageHeading.svelte';

	const session = getSession();
	const editable = canEdit(session);
	// Read again at each load: the app reloads the pages at the first use on a new day.
	let today = $state(localToday());

	let tab = $state<ExpenseTab>({ kind: 'all' });
	let limit = $state(PAGE_SIZE);
	const q = liveQuery((db) => {
		const now = localToday();
		today = now;
		return loadExpensesPage(db, tab, limit, now);
	});
	const data = $derived(q.data);

	const db = session.pinnedDb();
	let busy = $state(false);
	let showHistory = $state(false);

	let renaming = $state(false);
	let renameName = $state('');
	let renameError = $state<string>();
	let confirmingDelete = $state(false);

	let editingId = $state<number | null>(null);
	let fadingId = $state<number | null>(null);
	let removingId = $state<number | null>(null);
	let confirmingRemove = $state(false);
	let bulk = $state<{ merchant: string; category: SpendingCategory; count: number } | null>(null);
	let bulkOpen = $state(false);
	let importOpen = $state(false);
	let recurringOpen = $state(false);
	let skippedAtImport = $state<string | null>(null);

	// These modals are mounted only on an account tab. If that account vanishes (another Mac deleted it) the page
	// falls back to All without selectTab, so close them here or they would reopen on the next account tab.
	$effect(() => {
		const shown = data?.tab;
		if (shown?.kind !== 'account' || !data?.accounts.some((a) => a.id === shown.id)) {
			importOpen = false;
			recurringOpen = false;
		}
	});

	/** Every tab change goes through here: it resets paging and closes an open rename or row edit. */
	async function selectTab(next: ExpenseTab) {
		tab = next;
		limit = PAGE_SIZE;
		skippedAtImport = null;
		importOpen = false;
		recurringOpen = false;
		cancelRename();
		editingId = null;
		await q.refresh();
	}

	async function run(action: () => Promise<void>) {
		if (busy || !$editable) return;
		busy = true;
		try {
			await action();
		} finally {
			busy = false;
		}
	}

	function accountNameError(raw: string): string | null {
		return nameError(raw.trim(), 'Enter a name.');
	}

	async function createFirstAccount(name: string): Promise<string | undefined> {
		const error = accountNameError(name);
		if (error) return error;
		await run(async () => {
			let id: number | null = null;
			await attempt(async () => {
				id = await addExpenseAccount(db, name.trim());
			});
			if (id !== null) await selectTab({ kind: 'account', id });
			else await q.refresh();
		});
	}

	async function addAccount() {
		await run(async () => {
			let id: number | null = null;
			await attempt(async () => {
				id = await addExpenseAccount(db, 'New');
			});
			if (id === null) {
				await q.refresh();
				return;
			}
			await selectTab({ kind: 'account', id });
			renameName = 'New';
			renameError = undefined;
			renaming = true;
		});
	}

	function startRename() {
		const account = data?.accounts.find((a) => data.tab.kind === 'account' && a.id === data.tab.id);
		if (!account) return;
		renameName = account.name;
		renameError = undefined;
		renaming = true;
	}

	function cancelRename() {
		renaming = false;
		renameName = '';
		renameError = undefined;
	}

	async function saveRename() {
		const shown = data?.tab;
		if (!shown || shown.kind !== 'account') return;
		const id = shown.id;
		await run(async () => {
			const error = accountNameError(renameName);
			if (error) {
				renameError = error;
				return;
			}
			let saved = false;
			await attempt(async () => {
				await renameExpenseAccount(db, id, renameName.trim());
				saved = true;
			});
			if (saved) cancelRename();
			await q.refresh();
		});
	}

	async function focusRowButton(id: number, label: string) {
		await tick();
		document.querySelector<HTMLElement>(`[data-expense-id="${id}"] button[aria-label="${label}"]`)?.focus();
	}

	function cancelEdit() {
		const id = editingId;
		editingId = null;
		if (id !== null) void focusRowButton(id, 'Edit expense');
	}

	async function saveEdit(id: number, fields: ExpenseFields): Promise<Partial<Record<keyof ExpenseFields, string>> | undefined> {
		let errors: Partial<Record<keyof ExpenseFields, string>> | undefined;
		let saved = false;
		await run(async () => {
			const result = validateExpense(
				fields,
				(data?.accounts ?? []).map((a) => a.id)
			);
			if (!result.ok) {
				errors = result.errors;
				return;
			}
			await attempt(async () => {
				await updateExpense(db, id, result.values);
				saved = true;
			});
			if (saved) editingId = null;
			await q.refresh();
		});
		if (saved) await focusRowButton(id, 'Edit expense');
		return errors;
	}

	async function categorize(expense: Expense, category: SpendingCategory) {
		const fade = data?.tab.kind === 'uncategorized';
		await run(async () => {
			let count = 0;
			let saved = false;
			await attempt(async () => {
				await setExpenseCategory(db, expense.id, category);
				saved = true;
				count = await uncategorizedCountForMerchant(db, expense.merchant);
			});
			if (saved && fade) {
				// The row fades out for 300 ms once the write has succeeded, then the list drops it.
				fadingId = expense.id;
				await new Promise((resolve) => setTimeout(resolve, 300));
			}
			await q.refresh();
			fadingId = null;
			if (saved && count > 0) {
				bulk = { merchant: expense.merchant, category, count };
				bulkOpen = true;
			}
		});
	}

	async function changeCategory(expense: Expense, category: SpendingCategory) {
		await run(async () => {
			await attempt(() => setExpenseCategory(db, expense.id, category));
			await q.refresh();
		});
	}

	function closeBulk() {
		bulkOpen = false;
		bulk = null;
	}

	async function categorizeAll() {
		const pending = bulk;
		if (!pending) return;
		await run(async () => {
			await attempt(() => categorizeUncategorized(db, pending.merchant, pending.category));
			closeBulk();
			await q.refresh();
		});
	}

	function askRemove(id: number) {
		removingId = id;
		confirmingRemove = true;
	}

	function closeRemove() {
		confirmingRemove = false;
		removingId = null;
	}

	async function confirmRemove() {
		const id = removingId;
		if (id === null) return;
		await run(async () => {
			await attempt(async () => {
				await removeExpense(db, id);
				if (editingId === id) editingId = null;
			});
			closeRemove();
			await q.refresh();
		});
	}

	/** Paging is a read, so it works in read-only mode; it only waits for a running write. */
	async function loadMore() {
		if (busy) return;
		busy = true;
		try {
			limit += PAGE_SIZE;
			await q.refresh();
		} finally {
			busy = false;
		}
	}

	async function deleteAccount() {
		const shown = data?.tab;
		if (!shown || shown.kind !== 'account') return;
		const id = shown.id;
		await run(async () => {
			await attempt(() => removeExpenseAccount(db, id));
			confirmingDelete = false;
			await selectTab({ kind: 'all' });
		});
	}
</script>

{#if !data}
	{#if q.error}
		<p class="text-[12px] text-vault-red">{q.error}</p>
	{/if}
{:else}
	{@const shown = data.tab}
	<section class="mx-auto w-full max-w-[1320px]">
		<PageHeading eyebrow="Expenses" title="Track & categorize">
			{#snippet actions()}
				{#if data.accounts.length > 0 && shown.kind === 'account'}
					<AccountHeader
						{renaming}
						bind:name={renameName}
						error={renameError}
						editable={$editable}
						{busy}
						onrecurring={() => (recurringOpen = true)}
						onimport={() => (importOpen = true)}
						onrename={startRename}
						onsave={saveRename}
						oncancel={cancelRename}
						ondelete={() => (confirmingDelete = true)}
					/>
				{/if}
			{/snippet}
		</PageHeading>

		{#if q.error}
			<p class="mb-4 text-[12px] text-vault-red">{q.error}</p>
		{/if}

		{#if data.accounts.length === 0}
			<FirstAccountCard editable={$editable} oncreate={createFirstAccount} />
		{:else}
			<MonthSummaryCard
				totals={data.totals}
				monthLabel={monthYearLabel(today.slice(0, 7))}
				bind:showHistory
				onselectcategory={(category) => selectTab({ kind: 'category', category })}
			/>

			<ExpenseTabs
				items={tabItems(data.accounts, data.uncategorizedCount, shown)}
				current={shown}
				disabled={!$editable || busy}
				onselect={selectTab}
				onnew={addAccount}
			/>

			{#if data.uncategorizedCount > 0 && shown.kind !== 'uncategorized'}
				<div
					class="mb-4 flex items-center gap-2 rounded-lg border border-vault-warm/25 bg-vault-warm/8 px-4 py-2"
				>
					<span class="text-[12px] text-vault-warm">{needsCategorizingText(data.uncategorizedCount)}</span>
					<button
						type="button"
						class="text-[12px] font-medium text-vault-warm underline hover:brightness-110"
						onclick={() => selectTab({ kind: 'uncategorized' })}
					>
						Review
					</button>
				</div>
			{/if}

			{#if skippedAtImport}
				<div
					role="status"
					class="mb-4 flex items-center gap-2 rounded-lg border border-vault-warm/25 bg-vault-warm/8 px-4 py-2"
				>
					<span class="text-[12px] text-vault-warm">{skippedAtImport}</span>
				</div>
			{/if}

			{#if shown.kind !== 'uncategorized'}
				<AddExpenseForm
					accounts={data.accounts}
					tab={shown}
					{today}
					editable={$editable}
					onadded={q.refresh}
				/>
			{/if}

			<ExpenseList
				expenses={data.expenses}
				accounts={data.accounts}
				uncategorizedTab={shown.kind === 'uncategorized'}
				hasMore={data.hasMore}
				{editingId}
				{fadingId}
				editable={$editable}
				{busy}
				onedit={(id) => (editingId = id)}
				oncancel={cancelEdit}
				onsave={saveEdit}
				oncategorize={categorize}
				onchangecategory={changeCategory}
				onremove={askRemove}
				onloadmore={loadMore}
			/>
		{/if}
	</section>

	<RemoveExpenseModal
		bind:open={confirmingRemove}
		editable={$editable}
		{busy}
		onconfirm={confirmRemove}
		onclose={closeRemove}
	/>
	{#if bulk}
		<BulkCategorizeModal
			bind:open={bulkOpen}
			merchant={bulk.merchant}
			category={bulk.category}
			count={bulk.count}
			editable={$editable}
			{busy}
			onconfirm={categorizeAll}
			onclose={closeBulk}
		/>
	{/if}
	{#if shown.kind === 'account'}
		{@const account = data.accounts.find((a) => a.id === shown.id)}
		{#if account}
			{#key account.id}
				<ImportModal
					bind:open={importOpen}
					{db}
					accountId={account.id}
					accountName={account.name}
					editable={$editable}
					onimported={async (skipped) => {
						skippedAtImport = skipped > 0 ? skippedAtImportText(skipped) : null;
						await q.refresh();
					}}
				/>
				<RecurringModal
					bind:open={recurringOpen}
					{db}
					accountId={account.id}
					accountName={account.name}
					items={data.recurring}
					editable={$editable}
					onchanged={q.refresh}
				/>
			{/key}
		{/if}
	{/if}
	<DeleteAccountModal
		bind:open={confirmingDelete}
		editable={$editable}
		{busy}
		recurring={data.recurring.length}
		onconfirm={deleteAccount}
	/>
{/if}
