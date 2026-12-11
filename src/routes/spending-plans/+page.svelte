<script lang="ts">
	import { goto } from '$app/navigation';
	import { attempt } from '$lib/app/fileActions';
	import { liveQuery } from '$lib/app/liveQuery.svelte';
	import { canEdit, getSession } from '$lib/app/sessionContext';
	import { formatDollars } from '$lib/format/money';
	import PlanCategoryCard from '$lib/spending/PlanCategoryCard.svelte';
	import { summarize } from '$lib/spending/planMath';
	import { copyPlan, deletePlan, listPlans, makeCurrent, MAX_PLANS } from '$lib/spending/plans';
	import Badge from '$lib/ui/Badge.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import IconButton from '$lib/ui/IconButton.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import PageHeading from '$lib/ui/PageHeading.svelte';
	import WindfallPanel from '$lib/windfall/WindfallPanel.svelte';

	const session = getSession();
	const db = session.pinnedDb();
	const editable = canEdit(session);
	const q = liveQuery(listPlans);

	let selectedId = $state<number | undefined>(undefined);
	let busy = $state(false);
	let confirmingDelete = $state(false);
	let confirmingNew = $state(false);

	const plans = $derived(q.data ?? []);
	const selected = $derived(plans.find((p) => p.id === selectedId) ?? plans.find((p) => p.isCurrent) ?? plans[0]);
	const atLimit = $derived(plans.length >= MAX_PLANS);
	const summaries = $derived(selected ? summarize(selected) : []);

	async function run(action: () => Promise<void>) {
		if (busy) return;
		busy = true;
		try {
			await attempt(action);
		} finally {
			busy = false;
		}
	}

	function onMakeCurrent() {
		const plan = selected;
		if (!plan) return;
		return run(async () => {
			await makeCurrent(db, plan.id);
			await q.refresh();
		});
	}

	function onDelete() {
		const plan = selected;
		if (!plan) return;
		return run(async () => {
			await deletePlan(db, plan.id);
			await q.refresh();
			selectedId = undefined;
			confirmingDelete = false;
		});
	}

	function onCopy() {
		const plan = selected;
		if (!plan) return;
		return run(async () => {
			const newId = await copyPlan(db, plan.id);
			confirmingNew = false;
			await goto(`/spending-plans/${newId}/edit`);
		});
	}

	function itemLabel(n: number): string {
		return `${n} ${n === 1 ? 'item' : 'items'}`;
	}
</script>

<PageHeading eyebrow="Spending Plans" title="Conscious Spending" subtitle="Allocate your take-home across four buckets">
	{#snippet actions()}
		{#if q.data}
		{#if selected}
			<Button href="/spending-plans/{selected.id}/edit" disabled={!$editable}>
				<Icon name="pencil-square" class="size-4" />
				Edit plan
			</Button>
		{/if}
		{#if !atLimit}
			{#if selected}
				<Button variant="primary" onclick={() => (confirmingNew = true)} disabled={!$editable}>
					<Icon name="plus" class="size-4" />
					New plan
				</Button>
			{:else}
				<Button variant="primary" href="/spending-plans/create" disabled={!$editable}>
					<Icon name="plus" class="size-4" />
					New plan
				</Button>
			{/if}
		{/if}
		{/if}
	{/snippet}
</PageHeading>

{#if q.error}
	<p class="text-[12px] text-vault-red">{q.error}</p>
{/if}

{#if q.data}
	{#if plans.length === 0}
		<div
			class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-vault-card-bd bg-vault-card px-6 py-16"
		>
			<Icon name="banknotes" class="mb-4 size-12 text-vault-muted" />
			<div class="mb-1 font-display text-[22px] font-light text-vault-text">No spending plans yet</div>
			<div class="mb-6 text-[13px] text-vault-textsub">
				Create your first conscious spending plan to start allocating your income.
			</div>
			<Button variant="primary" href="/spending-plans/create" disabled={!$editable}>Create your first plan</Button>
		</div>
	{:else if selected}
		<div class="mb-6 flex flex-wrap gap-2.5">
			{#each plans as plan (plan.id)}
				{@const active = plan.id === selected.id}
				<button
					type="button"
					aria-pressed={active}
					onclick={() => (selectedId = plan.id)}
					class="min-w-[200px] cursor-pointer rounded-[10px] border px-[18px] py-3 text-left transition-all {active
						? 'border-vault-accent bg-vault-card'
						: 'border-vault-card-bd bg-transparent'}"
				>
					<div class="mb-1 flex items-center gap-2">
						<span class="font-display text-[15px] font-normal {active ? 'text-vault-text' : 'text-vault-textsub'}">{plan.name}</span>
						{#if plan.isCurrent}<Badge tone="accent">Current</Badge>{/if}
					</div>
					<div class="mb-1 text-[11px] text-vault-muted">{itemLabel(plan.items.length)}</div>
					<div class="font-display text-[13px] font-light {active ? 'text-vault-accent' : 'text-vault-textsub'}">
						{formatDollars(plan.monthlyIncome)}<span class="text-[10px] text-vault-muted">/mo</span>
					</div>
				</button>
			{/each}
		</div>

		<div class="mb-6 rounded-2xl border border-vault-card-bd bg-vault-card px-7 py-6">
			<div class="flex items-start justify-between">
				<div>
					<div class="mb-2 flex items-center gap-2.5">
						<span class="font-display text-[22px] font-normal text-vault-text">{selected.name}</span>
						{#if selected.isCurrent}
							<Badge tone="accent">Current</Badge>
						{:else}
							<Badge tone="muted">Draft</Badge>
						{/if}
					</div>
					<div class="flex flex-wrap gap-6">
						<div>
							<div class="mb-0.5 text-[10px] text-vault-muted" style="letter-spacing: 0.08em;">TAKE-HOME</div>
							<div class="font-display text-[20px] font-light text-vault-text">
								{formatDollars(selected.monthlyIncome)}<span class="text-[12px] text-vault-muted">/mo</span>
							</div>
						</div>
						{#if selected.grossMonthlyIncome !== 0}
							<div>
								<div class="mb-0.5 text-[10px] text-vault-muted" style="letter-spacing: 0.08em;">GROSS</div>
								<div class="font-display text-[20px] font-light text-vault-textsub">
									{formatDollars(selected.grossMonthlyIncome)}<span class="text-[12px] text-vault-muted">/mo</span>
								</div>
							</div>
						{/if}
						{#if selected.preTaxInvestments !== 0}
							<div>
								<div class="mb-0.5 text-[10px] text-vault-muted" style="letter-spacing: 0.08em;">PRE-TAX INVEST</div>
								<div class="font-display text-[20px] font-light text-vault-textsub">
									{formatDollars(selected.preTaxInvestments)}<span class="text-[12px] text-vault-muted">/mo</span>
								</div>
							</div>
						{/if}
					</div>
				</div>
				<div class="flex items-center gap-1.5">
					{#if !selected.isCurrent}
						<Button size="sm" variant="primary" onclick={onMakeCurrent} disabled={!$editable || busy}>Make current</Button>
					{/if}
					{#if plans.length > 1}
						<IconButton
							icon="trash"
							label="Delete plan"
							onclick={() => (confirmingDelete = true)}
							disabled={!$editable || busy}
						/>
					{/if}
				</div>
			</div>
		</div>

		<div class="flex flex-col gap-4">
			{#each summaries as summary (summary.category)}
				<PlanCategoryCard plan={selected} {summary} />
			{/each}
		</div>

		<div class="mt-6">
			<WindfallPanel />
		</div>

		<Modal
			bind:open={confirmingDelete}
			title="Delete {selected.name}?"
			description="This will permanently delete this spending plan and all of its items. This action cannot be undone."
		>
			{#snippet actions()}
				<Button variant="ghost" onclick={() => (confirmingDelete = false)}>Cancel</Button>
				<Button variant="danger" onclick={onDelete} disabled={!$editable || busy}>Delete plan</Button>
			{/snippet}
		</Modal>

		<Modal
			bind:open={confirmingNew}
			title="Start with {selected.name}?"
			description="Copy this plan as a starting point, or start with a blank plan."
		>
			{#snippet actions()}
				<Button variant="ghost" onclick={() => (confirmingNew = false)}>Cancel</Button>
				<Button href="/spending-plans/create" disabled={!$editable || busy}>Start blank</Button>
				<Button variant="primary" onclick={onCopy} disabled={!$editable || busy}>Copy {selected.name}</Button>
			{/snippet}
		</Modal>
	{/if}
{/if}
