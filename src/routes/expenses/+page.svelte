<script lang="ts">
	import { liveQuery } from '$lib/app/liveQuery.svelte';
	import { attempt } from '$lib/app/fileActions';
	import { canEdit, getSession } from '$lib/app/sessionContext';
	import AccountHeader from '$lib/expenses/AccountHeader.svelte';
	import AddExpenseForm from '$lib/expenses/AddExpenseForm.svelte';
	import DeleteAccountModal from '$lib/expenses/DeleteAccountModal.svelte';
	import { addExpenseAccount, removeExpenseAccount, renameExpenseAccount } from '$lib/expenses/expenseAccounts';
	import { PAGE_SIZE, type ExpenseTab } from '$lib/expenses/expenseList';
	import ExpenseTabs from '$lib/expenses/ExpenseTabs.svelte';
	import { needsCategorizingText, tabItems } from '$lib/expenses/expensesView';
	import FirstAccountCard from '$lib/expenses/FirstAccountCard.svelte';
	import MonthSummaryCard from '$lib/expenses/MonthSummaryCard.svelte';
	import { loadExpensesPage } from '$lib/expenses/pageData';
	import { localToday, monthYearLabel } from '$lib/format/dates';
	import { nameError } from '$lib/forms/fields';
	import PageHeading from '$lib/ui/PageHeading.svelte';

	const session = getSession();
	const editable = canEdit(session);
	const today = localToday();

	let tab = $state<ExpenseTab>({ kind: 'all' });
	let limit = $state(PAGE_SIZE);
	const q = liveQuery((db) => loadExpensesPage(db, tab, limit, today));
	const data = $derived(q.data);

	const db = session.pinnedDb();
	let busy = $state(false);
	let showHistory = $state(false);

	let renaming = $state(false);
	let renameName = $state('');
	let renameError = $state<string>();
	let confirmingDelete = $state(false);

	/** Every tab change goes through here: it resets paging and closes an open rename (and, later, an edit). */
	async function selectTab(next: ExpenseTab) {
		tab = next;
		limit = PAGE_SIZE;
		cancelRename();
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

			{#if shown.kind !== 'uncategorized'}
				<AddExpenseForm
					accounts={data.accounts}
					tab={shown}
					{today}
					editable={$editable}
					onadded={q.refresh}
				/>
			{/if}

			<!-- Task 6: the expense list, row editing, categorizing, bulk categorize, remove and load more. -->
			<!-- Task 11: the import modal, opened from AccountHeader's onimport. -->
		{/if}
	</section>

	<DeleteAccountModal bind:open={confirmingDelete} editable={$editable} {busy} onconfirm={deleteAccount} />
{/if}
