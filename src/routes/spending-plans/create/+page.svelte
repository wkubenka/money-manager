<script lang="ts">
	import { goto } from '$app/navigation';
	import { attempt } from '$lib/app/fileActions';
	import { liveQuery } from '$lib/app/liveQuery.svelte';
	import { canEdit, getSession } from '$lib/app/sessionContext';
	import { EMPTY_PLAN_FORM, validatePlanForm, type PlanFormFields } from '$lib/spending/planForm';
	import { createPlan, listPlans, MAX_PLANS } from '$lib/spending/plans';
	import Button from '$lib/ui/Button.svelte';
	import Checkbox from '$lib/ui/Checkbox.svelte';
	import PageHeading from '$lib/ui/PageHeading.svelte';
	import TextField from '$lib/ui/TextField.svelte';

	const session = getSession();
	const db = session.pinnedDb();
	const editable = canEdit(session);
	const q = liveQuery(listPlans);

	let form = $state<PlanFormFields>({ ...EMPTY_PLAN_FORM });
	let includeDefaults = $state(true);
	let errors = $state<Partial<Record<keyof PlanFormFields, string>>>({});
	let busy = $state(false);

	const atLimit = $derived((q.data?.length ?? 0) >= MAX_PLANS);
	const disabled = $derived(!$editable || busy);

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (busy || atLimit || !$editable) return;
		busy = true;
		try {
			errors = {};
			const result = validatePlanForm(form);
			if (!result.ok) {
				errors = result.errors;
				return;
			}
			let newId: number | undefined;
			await attempt(async () => {
				newId = await createPlan(db, result.values, includeDefaults);
			});
			if (newId !== undefined) await goto(`/spending-plans/${newId}/edit`);
		} finally {
			busy = false;
		}
	}
</script>

<div class="mx-auto w-full max-w-[760px]">
	<div class="mb-6">
		<a href="/spending-plans" class="text-[12px] text-vault-textsub transition-colors hover:text-vault-text">
			← Back to plans
		</a>
	</div>

	<PageHeading eyebrow="New Plan" title="Start a fresh plan" subtitle="Set your take-home and we'll do the math" />

	<div class="rounded-2xl border border-vault-card-bd bg-vault-card px-8 py-7">
		<form onsubmit={onSubmit} class="flex flex-col gap-5">
			<TextField
				label="Plan name"
				placeholder="e.g. Current Plan"
				autofocus
				bind:value={form.name}
				error={errors.name}
				{disabled}
			/>

			<div class="grid grid-cols-2 gap-4">
				<TextField
					label="Monthly take-home"
					prefix="$"
					placeholder="5,000.00"
					inputmode="decimal"
					bind:value={form.monthlyIncome}
					error={errors.monthlyIncome}
					{disabled}
				/>
				<TextField
					label="Gross monthly income"
					description="Total income before taxes and deductions."
					prefix="$"
					placeholder="7,000.00"
					inputmode="decimal"
					bind:value={form.grossMonthlyIncome}
					error={errors.grossMonthlyIncome}
					{disabled}
				/>
				<TextField
					label="Pre-tax investments"
					description="401(k), HSA, and other pre-tax contributions."
					prefix="$"
					placeholder="500.00"
					inputmode="decimal"
					bind:value={form.preTaxInvestments}
					error={errors.preTaxInvestments}
					{disabled}
				/>
				<TextField
					label="Fixed costs buffer"
					description="Percentage added for unexpected expenses."
					type="number"
					step={1}
					min={0}
					max={30}
					suffix="%"
					bind:value={form.fixedCostsMiscPercent}
					error={errors.fixedCostsMiscPercent}
					{disabled}
				/>
			</div>

			<div class="border-t border-vault-card-bd pt-5">
				<Checkbox label="Include common expense line items" bind:checked={includeDefaults} {disabled} />
			</div>

			<div class="flex items-center gap-3 pt-2">
				<Button variant="primary" type="submit" disabled={disabled || atLimit}>Create plan</Button>
				<Button variant="ghost" href="/spending-plans">Cancel</Button>
				{#if atLimit}
					<span class="text-[12px] text-vault-red">You can have up to {MAX_PLANS} plans.</span>
				{/if}
			</div>
		</form>
	</div>
</div>
