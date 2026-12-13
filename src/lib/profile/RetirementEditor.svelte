<script lang="ts">
	import { untrack } from 'svelte';
	import { attempt } from '../app/fileActions';
	import { canEdit, getSession } from '../app/sessionContext';
	import { localToday } from '../format/dates';
	import { draftCommits } from '../ui/draftCommits';
	import TextField from '../ui/TextField.svelte';
	import { birthdayCommitHandlers } from './birthdayCommit';
	import { saveRetirementSettings, type Profile } from './profile';
	import {
		commitAction,
		refillDraft,
		retirementFields,
		validateRetirement,
		type RetirementFields
	} from './profileForm';

	let {
		profile,
		labels,
		onsaved,
		invalid = $bindable(false)
	}: {
		profile: Profile;
		labels: 'netWorth' | 'dashboard';
		onsaved: () => void | Promise<void>;
		/** True while a field shows an error. The cards keep the editor up meanwhile. */
		invalid?: boolean;
	} = $props();

	const session = getSession();
	const db = session.pinnedDb();
	const editable = canEdit(session);
	const names = $derived(
		labels === 'netWorth'
			? { age: 'Retire age', rate: 'Return %', withdraw: 'Withdraw %' }
			: { age: 'Retire Age', rate: 'Return %', withdraw: 'Withdrawal %' }
	);

	let draft = $state<RetirementFields>(untrack(() => retirementFields(profile)));
	let errors = $state<Partial<Record<keyof RetirementFields, string>>>({});
	// Set with the errors, not in an effect: the card decides whether to keep the editor in the same flush as the blur.
	function showErrors(next: Partial<Record<keyof RetirementFields, string>>) {
		errors = next;
		invalid = Object.keys(next).length > 0;
	}
	let birthdayInput = $state<HTMLInputElement>();
	// A partly cleared or partly typed birthday reads as '': say so, and don't save it as no birthday.
	const birthdayIncomplete = () => birthdayInput?.validity.badInput ?? false;
	const today = localToday();

	const commits = draftCommits<RetirementFields>({
		filled: untrack(() => retirementFields(profile)),
		getDraft: () => ({ ...draft }),
		setDraft: (next) => (draft = next),
		refill: refillDraft,
		// Nothing changed since the last save or load (tabbing through, Enter then blur): no write, no publish.
		changed: (d, filled) => birthdayIncomplete() || commitAction(d, filled) === 'save',
		onUnchanged: () => showErrors({}),
		save: async (submitted) => {
			if (!$editable) return false;
			const result = validateRetirement(submitted, today, { birthdayIncomplete: birthdayIncomplete() });
			showErrors(result.ok ? {} : result.errors);
			if (!result.ok) return false;
			let saved = false;
			await attempt(async () => {
				await saveRetirementSettings(db, result.values);
				saved = true;
			});
			return saved;
		},
		afterSave: () => onsaved()
	});
	function commit() {
		if ($editable) void commits.commit();
	}
	const birthday = birthdayCommitHandlers(commit);

	// The profile changes underneath the editor: our own save, a reload from the other Mac, "Open for editing".
	$effect(() => {
		const next = retirementFields(profile);
		untrack(() => commits.reload(next));
	});
</script>

<div class="mt-4 border-t border-vault-card-bd pt-4">
	<div class="mb-3">
		<TextField
			label="Birthday"
			type="date"
			max={today}
			bind:value={draft.dateOfBirth}
			bind:inputRef={birthdayInput}
			error={errors.dateOfBirth}
			{...birthday}
			disabled={!$editable}
		/>
	</div>
	<div class="grid grid-cols-3 gap-3">
		<TextField
			label={names.age}
			type="number"
			min={1}
			max={120}
			step={1}
			bind:value={draft.retirementAge}
			error={errors.retirementAge}
			onchange={commit}
			disabled={!$editable}
		/>
		<TextField
			label={names.rate}
			type="number"
			min={0}
			max={30}
			step={0.1}
			bind:value={draft.expectedReturn}
			error={errors.expectedReturn}
			onchange={commit}
			disabled={!$editable}
		/>
		<TextField
			label={names.withdraw}
			type="number"
			min={0}
			max={30}
			step={0.1}
			bind:value={draft.withdrawalRate}
			error={errors.withdrawalRate}
			onchange={commit}
			disabled={!$editable}
		/>
	</div>
</div>
