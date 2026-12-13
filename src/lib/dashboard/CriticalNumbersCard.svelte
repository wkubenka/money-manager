<script lang="ts">
	import { tick } from 'svelte';
	import { attempt } from '../app/fileActions';
	import { getSession } from '../app/sessionContext';
	import type { Ymd } from '../format/dates';
	import type { Account } from '../netWorth/accounts';
	import { categoryTotals } from '../netWorth/netWorthMath';
	import RetirementEditor from '../profile/RetirementEditor.svelte';
	import { saveEmergencyFundMonths, type Profile } from '../profile/profile';
	import { checkEmergencyFundMonths } from '../profile/profileForm';
	import { commitQueue } from '../ui/commitQueue';
	import { focusLeft, shown } from '../ui/focusLatch';
	import type { Plan } from '../spending/plans';
	import { debtFreeView, emergencyFundView, retirementPrompt, retirementView } from './dashboardView';

	let {
		accounts,
		plan,
		profile,
		today,
		editable,
		onsaved
	}: {
		accounts: Account[];
		plan: Plan | null;
		profile: Profile;
		today: Ymd;
		editable: boolean;
		onsaved: () => Promise<void>;
	} = $props();

	let focusInEditor = $state(false);
	let editorInvalid = $state(false);
	let editorBox = $state<HTMLElement>();

	const db = getSession().pinnedDb();
	const fund = $derived(emergencyFundView(accounts, plan, profile.emergencyFundMonths));
	const debt = $derived(debtFreeView(accounts, plan, today));
	const retirement = $derived(retirementView(profile, categoryTotals(accounts).investments, plan, today));
	// The latch keeps the editor up while focus is in it, even after the birthday saves and the rule hides it. It also
	// stays while a field shows an error.
	const editorShown = $derived(shown(retirement.editorVisible, focusInEditor, editorInvalid));
	const prompt = $derived(retirementPrompt(editorShown));

	// The emergency fund goal: click (or Enter/Space) opens a number input that commits on `change`.
	let goalOpen = $state(false);
	let goalStart = $state('');
	// The months being saved, shown until the reload lands.
	let goalSaving = $state<number | null>(null);
	// The latest months committed. Arrow keys step and commit, so more can come during a save: the queue saves the
	// latest once that save is done.
	let goalWanted = 0;
	const saveGoalQueue = commitQueue(async () => {
		if (!editable) return;
		const months = goalWanted;
		goalSaving = months;
		try {
			await attempt(() => saveEmergencyFundMonths(db, months));
			await onsaved();
		} finally {
			goalSaving = null;
		}
	});
	let refocusGoal = false;
	let goalInput = $state<HTMLInputElement>();
	let goalButton = $state<HTMLElement>();
	const goalMonths = $derived(goalSaving ?? profile.emergencyFundMonths);

	async function openGoal() {
		if (!editable || goalOpen) return;
		goalStart = String(goalMonths);
		goalOpen = true;
		await tick();
		goalInput?.focus();
		goalInput?.select();
	}

	function onGoalButtonKey(event: KeyboardEvent) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			void openGoal();
		}
	}

	async function closeGoal() {
		goalOpen = false;
		if (refocusGoal) {
			refocusGoal = false;
			await tick();
			goalButton?.focus();
		}
	}

	function onGoalInputKey(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			// Blurring commits through `change`, then the blur closes the input.
			event.preventDefault();
			refocusGoal = true;
			goalInput?.blur();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			refocusGoal = true;
			void closeGoal();
		}
	}

	function onGoalBlur() {
		if (goalOpen) void closeGoal();
	}

	function commitGoal(event: Event) {
		// Escape closed it first: nothing saves.
		if (!goalOpen) return;
		const months = checkEmergencyFundMonths((event.currentTarget as HTMLInputElement).value);
		if (months === null) {
			// Out of range or not a whole number: revert silently.
			void closeGoal();
			return;
		}
		saveGoal(months);
	}

	function saveGoal(months: number) {
		if (!editable) return;
		goalWanted = months;
		void saveGoalQueue();
	}
</script>

{#snippet label(dot: string, text: string)}
	<div class="flex items-center gap-2">
		<span class="size-1.5 rounded-full {dot}"></span>
		<span class="text-[11px] tracking-[0.1em] text-vault-muted uppercase">{text}</span>
	</div>
{/snippet}

<div class="rounded-xl border border-vault-card-bd bg-vault-card px-[26px] py-[22px]">
	<div class="eyebrow">Critical Numbers</div>
	<div class="flex flex-col">
		<div class="py-3.5">
			<div class="mb-1.5 flex items-baseline justify-between">
				{@render label('bg-vault-accent', 'Emergency Fund')}
				{#if fund.runwayText !== null}
					<span class="text-[11px] {fund.runwayRed ? 'text-vault-red' : 'text-vault-accent'}">{fund.runwayText}</span>
				{/if}
			</div>
			<div class="mb-2 flex items-baseline justify-between">
				<span class="font-display text-[24px] text-vault-text">{fund.balanceText}</span>
				<span class="text-[10px] text-vault-muted">
					Goal:
					{#if goalOpen}
						<input
							bind:this={goalInput}
							type="number"
							min="3"
							max="24"
							value={goalStart}
							aria-label="Emergency fund target in months"
							disabled={!editable}
							onchange={commitGoal}
							onkeydown={onGoalInputKey}
							onblur={onGoalBlur}
							class="w-10 border-b border-vault-card-bd bg-transparent text-[12px] font-semibold text-vault-text focus:border-vault-accent focus:outline-none"
						/>
					{:else}
						<span
							bind:this={goalButton}
							role="button"
							tabindex="0"
							aria-label="Edit emergency fund target in months"
							aria-disabled={editable ? undefined : 'true'}
							onclick={openGoal}
							onkeydown={onGoalButtonKey}
							class="text-[12px] font-semibold text-vault-text {editable
								? 'cursor-pointer underline decoration-vault-textsub underline-offset-[3px] hover:decoration-vault-text'
								: 'cursor-not-allowed opacity-50'}">{goalMonths}</span
						>
					{/if}
					months
				</span>
			</div>
			{#if fund.barPercent !== null}
				<div class="h-[4px] overflow-hidden rounded-[2px] bg-vault-card-bd">
					<div class="h-full rounded-[2px] bg-vault-accent" style="width: {fund.barPercent}%; opacity: 0.85;"></div>
				</div>
			{/if}
		</div>

		{#if debt}
			<div class="h-px bg-vault-card-bd"></div>
			{#if debt.kind === 'payoff'}
				<a href="/debt-payoff" class="-mx-2 block rounded-md px-2 py-3.5 transition-colors hover:bg-vault-card-hov">
					<div class="mb-1.5 flex items-baseline justify-between">
						{@render label('bg-vault-warm', 'Debt Free')}
						<span class="text-[11px] text-vault-red">{debt.remainingText}</span>
					</div>
					<div class="flex items-baseline justify-between">
						<span class="font-display text-[24px] text-vault-warm">{debt.dateText}</span>
						<span class="text-[10px] text-vault-muted">on current plan</span>
					</div>
				</a>
			{:else}
				<a href={debt.href} class="-mx-2 block rounded-md px-2 py-3.5 transition-colors hover:bg-vault-card-hov">
					<div class="mb-1.5">{@render label('bg-vault-warm', 'Debt Free')}</div>
					<div class="text-[12px] text-vault-muted">
						Add a "Debt Payments" item to your spending plan to see your payoff date.
					</div>
				</a>
			{/if}
		{/if}

		<div class="h-px bg-vault-card-bd"></div>
		{#if retirement.card.kind === 'projection'}
			<a href="/net-worth" class="-mx-2 block rounded-md px-2 py-3.5 transition-colors hover:bg-vault-card-hov">
				<div class="mb-1.5 flex items-baseline justify-between">
					{@render label('bg-vault-blue', 'Est. at Retirement')}
					{#if retirement.card.safeText}
						<span class="text-[11px] text-vault-textsub">{retirement.card.safeText}</span>
					{/if}
				</div>
				<div class="flex items-baseline justify-between">
					<span class="font-display text-[24px] text-vault-accent">{retirement.card.projectedText}</span>
					<span class="text-[10px] text-vault-muted">{retirement.card.ageText}</span>
				</div>
			</a>
		{:else if prompt.href}
			<a href={prompt.href} class="-mx-2 block rounded-md px-2 py-3.5 transition-colors hover:bg-vault-card-hov">
				<div class="mb-1.5">{@render label('bg-vault-blue', 'Est. at Retirement')}</div>
				<div class="text-[12px] text-vault-muted">{prompt.text}</div>
			</a>
		{:else}
			<div class="py-3.5">
				<div class="mb-1.5">{@render label('bg-vault-blue', 'Est. at Retirement')}</div>
				<div class="text-[12px] text-vault-muted">{prompt.text}</div>
			</div>
		{/if}
	</div>

	{#if editorShown}
		<div
			bind:this={editorBox}
			onfocusin={() => (focusInEditor = true)}
			onfocusout={(e) => {
				if (editorBox && focusLeft(e.relatedTarget as Node | null, editorBox)) focusInEditor = false;
			}}
		>
			<RetirementEditor {profile} labels="dashboard" {onsaved} bind:invalid={editorInvalid} />
		</div>
	{/if}
</div>
