<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { page } from '$app/state';
	import { attempt } from '$lib/app/fileActions';
	import { liveQuery } from '$lib/app/liveQuery.svelte';
	import { canEdit, getSession } from '$lib/app/sessionContext';
	import { formatDollars, formatPercent } from '$lib/format/money';
	import { CATEGORY } from '$lib/spending/category';
	import EditCategoryCard from '$lib/spending/EditCategoryCard.svelte';
	import { nextFormFields, validatePlanForm, type PlanFormFields } from '$lib/spending/planForm';
	import { summarize } from '$lib/spending/planMath';
	import { getPlan, updatePlanDetails, type Plan } from '$lib/spending/plans';
	import Badge from '$lib/ui/Badge.svelte';
	import Button from '$lib/ui/Button.svelte';
	import PageHeading from '$lib/ui/PageHeading.svelte';
	import TextField from '$lib/ui/TextField.svelte';

	const session = getSession();
	const db = session.pinnedDb();
	const editable = canEdit(session);
	const id = Number(page.params.id);
	const q = liveQuery((db) => getPlan(db, id));

	let form = $state<PlanFormFields | null>(null);
	// What the form was last filled with: while it still shows that (nothing typed), a changed plan refills it.
	let lastFilled: PlanFormFields | null = null;
	let errors = $state<Partial<Record<keyof PlanFormFields, string>>>({});
	let busy = $state(false);
	let saved = $state(false);
	let savedTimer: ReturnType<typeof setTimeout> | undefined;

	function refill(plan: Plan) {
		const next = nextFormFields(form, lastFilled, plan);
		form = next.form;
		lastFilled = next.lastFilled;
	}

	// The plan loads, or changes underneath the form: a reload from the other Mac, an idle resume, "Open for editing".
	$effect(() => {
		const plan = q.data;
		if (plan) untrack(() => refill(plan));
	});

	onDestroy(() => clearTimeout(savedTimer));

	const disabled = $derived(!$editable || busy);
	const summaries = $derived(q.data ? summarize(q.data) : []);
	const guiltFree = $derived(summaries.find((s) => s.category === 'guilt_free'));

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		const plan = q.data;
		if (busy || !$editable || !plan || !form) return;
		busy = true;
		try {
			errors = {};
			saved = false;
			clearTimeout(savedTimer);
			const submitted = { ...form };
			const result = validatePlanForm(submitted);
			if (!result.ok) {
				errors = result.errors;
				return;
			}
			let ok = false;
			await attempt(async () => {
				await updatePlanDetails(db, plan.id, result.values);
				ok = true;
			});
			if (!ok) return;
			// The saved plan replaces the submitted fields unless the user typed during the save (a reload landing
			// meanwhile decides the same way). A reload that failed leaves the fields as submitted.
			lastFilled = submitted;
			await q.refresh();
			await q.settled();
			if (q.data && !q.error) refill(q.data);
			saved = true;
			savedTimer = setTimeout(() => (saved = false), 2000);
		} finally {
			busy = false;
		}
	}
</script>

{#if q.data === undefined}
	{#if q.error}
		<p class="text-[12px] text-vault-red">{q.error}</p>
	{/if}
{:else if q.data === null}
	<div class="mb-6">
		<a href="/spending-plans" class="text-[12px] text-vault-textsub transition-colors hover:text-vault-text">
			← Back to plans
		</a>
	</div>
	<p class="text-[13px] text-vault-textsub">This plan isn't in this file.</p>
{:else}
	{@const plan = q.data}
	<div class="mx-auto w-full max-w-[1320px]">
		<div class="mb-6">
			<a href="/spending-plans" class="text-[12px] text-vault-textsub transition-colors hover:text-vault-text">
				← Back to plan
			</a>
		</div>

		<PageHeading eyebrow="Edit Plan" title={plan.name} />

		{#if q.error}
			<p class="mb-4 text-[12px] text-vault-red">{q.error}</p>
		{/if}

		<div class="mb-5 rounded-2xl border border-vault-card-bd bg-vault-card px-[26px] py-[22px]">
			<div class="eyebrow mb-4" style="letter-spacing: 0.13em;">Plan Details</div>

			{#if form}
				<form onsubmit={onSubmit}>
					<div class="grid grid-cols-2 gap-4">
						<TextField label="Plan name" bind:value={form.name} error={errors.name} disabled={!$editable} />
						<TextField
							label="Monthly take-home"
							prefix="$"
							inputmode="decimal"
							bind:value={form.monthlyIncome}
							error={errors.monthlyIncome}
							disabled={!$editable}
						/>
						<TextField
							label="Gross monthly income"
							description="Your total income before taxes and deductions."
							prefix="$"
							inputmode="decimal"
							bind:value={form.grossMonthlyIncome}
							error={errors.grossMonthlyIncome}
							disabled={!$editable}
						/>
						<TextField
							label="Pre-tax investments"
							description="401(k), HSA, and other pre-tax contributions."
							prefix="$"
							inputmode="decimal"
							bind:value={form.preTaxInvestments}
							error={errors.preTaxInvestments}
							disabled={!$editable}
						/>
						<TextField
							label="Fixed costs buffer"
							description="Percentage added to fixed costs for unexpected expenses."
							type="number"
							step={1}
							min={0}
							max={30}
							suffix="%"
							bind:value={form.fixedCostsMiscPercent}
							error={errors.fixedCostsMiscPercent}
							disabled={!$editable}
						/>
					</div>

					<div class="mt-5 flex items-center gap-4">
						<Button variant="primary" type="submit" {disabled}>Save details</Button>
						{#if saved}
							<span class="text-[12px] text-vault-accent">Saved.</span>
						{/if}
					</div>
				</form>
			{/if}
		</div>

		<div class="flex flex-col gap-4">
			{#each summaries as summary (summary.category)}
				{#if summary.category !== 'guilt_free'}
					<EditCategoryCard
						{plan}
						category={summary.category}
						{summary}
						editable={$editable}
						onchange={q.refresh}
					/>
				{/if}
			{/each}

			{#if guiltFree}
				<div class="rounded-2xl border border-vault-card-bd bg-vault-card px-[26px] py-5">
					<div class="flex items-center justify-between">
						<div class="flex items-center gap-2.5">
							<span class="size-[7px] rounded-full" style="background: {CATEGORY.guilt_free.color};"></span>
							<span class="font-display text-[15px] font-normal text-vault-text">{CATEGORY.guilt_free.label}</span>
							<Badge tone={guiltFree.healthy ? 'accent' : 'warm'}>{formatPercent(guiltFree.percent)}%</Badge>
							<span class="text-[11px] text-vault-muted">ideal: {CATEGORY.guilt_free.idealLabel}</span>
						</div>
						<span
							class="font-display text-[18px] font-light {guiltFree.total < 0 ? 'text-vault-red' : 'text-vault-text'}"
						>
							{formatDollars(guiltFree.total)}
						</span>
					</div>
					<div class="mt-2 text-[11px] italic text-vault-muted">Automatically calculated from remaining income</div>
				</div>
			{/if}
		</div>
	</div>
{/if}
