<script lang="ts">
	import { rawDollars } from '../format/money';
	import { focusLeft, shown } from '../ui/focusLatch';
	import IconButton from '../ui/IconButton.svelte';
	import RetirementEditor from './RetirementEditor.svelte';
	import type { Profile } from './profile';
	import { assumedRate, percentLabel, type NetWorthProjection } from './retirement';

	let {
		profile,
		projection,
		onsaved
	}: {
		profile: Profile;
		projection: NetWorthProjection | null;
		onsaved: () => void | Promise<void>;
	} = $props();

	let adjusting = $state(false);
	let focusInEditor = $state(false);
	let editorInvalid = $state(false);
	let editorBox = $state<HTMLElement>();
	const rows = $derived(
		projection
			? [
					{ label: 'Age now', value: String(projection.currentAge), muted: false },
					{ label: 'Years to retirement', value: String(projection.yearsToRetirement), muted: false },
					{ label: 'Invested today', value: rawDollars(projection.investedToday), muted: false },
					{ label: 'Adding monthly', value: rawDollars(projection.monthlyContribution), muted: false },
					{
						label: 'Return assumed',
						value: `${percentLabel(assumedRate(profile.expectedReturn))}%/yr`,
						muted: true
					}
				]
			: []
	);
</script>

<div class="rounded-2xl border border-vault-card-bd bg-vault-card px-[26px] py-6">
	<div class="flex items-center justify-between">
		<div class="eyebrow text-vault-textsub" style="letter-spacing: 0.13em;">Retirement Estimator</div>
		{#if projection}
			<IconButton icon="cog-6-tooth" label="Adjust assumptions" onclick={() => (adjusting = !adjusting)} />
		{/if}
	</div>

	{#if projection}
		<p class="mt-3 font-display text-[13px] italic text-vault-textsub">
			Where you're headed at {profile.retirementAge}
		</p>
		<div class="mt-1">
			<span class="font-display text-[36px] font-light text-vault-accent">{rawDollars(projection.projectedCents)}</span>
			<div class="text-[11px] text-vault-muted">projected balance at retirement</div>
		</div>

		<div class="mt-4 flex flex-col gap-2.5 border-t border-vault-card-bd pt-4">
			{#each rows as row (row.label)}
				<div class="flex items-center justify-between">
					<span class="text-[11px] tracking-[0.06em] text-vault-muted">{row.label}</span>
					<span class="font-display text-[16px] font-light {row.muted ? 'text-vault-textsub' : 'text-vault-text'}">
						{row.value}
					</span>
				</div>
			{/each}
		</div>

		<div class="mt-4 rounded-[10px] border border-vault-accent/25 bg-vault-accent/10 px-[18px] py-4">
			<div class="text-[10px] font-semibold tracking-[0.13em] text-vault-accent">SAFE WITHDRAWAL</div>
			<div class="mt-1">
				<span class="font-display text-[22px] font-light text-vault-text">{rawDollars(projection.safeMonthlyCents)}</span><span class="text-[12px] text-vault-muted">/mo</span>
			</div>
			<div class="text-[11px] text-vault-muted">
				at {percentLabel(assumedRate(profile.withdrawalRate))}% withdrawal rate
			</div>
		</div>
	{:else}
		<p class="mt-3 text-[13px] text-vault-textsub">Set your birthday and retirement age to see a projection.</p>
	{/if}

	{#if shown(adjusting || !projection, focusInEditor, editorInvalid)}
		<!-- The latch keeps the editor up while focus is in it, even after a save creates the projection. It also stays while a field shows an error. -->
		<div
			bind:this={editorBox}
			onfocusin={() => (focusInEditor = true)}
			onfocusout={(e) => {
				if (editorBox && focusLeft(e.relatedTarget as Node | null, editorBox)) focusInEditor = false;
			}}
		>
			<RetirementEditor {profile} labels="netWorth" {onsaved} bind:invalid={editorInvalid} />
		</div>
	{/if}
</div>
