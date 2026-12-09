<script lang="ts">
	import { attempt } from '../app/fileActions';
	import { liveQuery } from '../app/liveQuery.svelte';
	import { canEdit, getSession } from '../app/sessionContext';
	import Button from '../ui/Button.svelte';
	import IconButton from '../ui/IconButton.svelte';
	import TextField from '../ui/TextField.svelte';
	import {
		getWindfallSplit,
		saveWindfallSplit,
		WINDFALL_BUCKETS,
		windfallTotal,
		type WindfallSplit
	} from './windfall';

	const session = getSession();
	const db = session.pinnedDb();
	const editable = canEdit(session);
	const q = liveQuery(getWindfallSplit);

	let editing = $state(false);
	let saving = $state(false);
	let draft = $state<Record<keyof WindfallSplit, string>>({ savings: '', investments: '', guiltFree: '', debt: '' });

	const numbers = $derived<WindfallSplit>({
		savings: Number(draft.savings),
		investments: Number(draft.investments),
		guiltFree: Number(draft.guiltFree),
		debt: Number(draft.debt)
	});
	const total = $derived(windfallTotal(numbers));
	const wholeNumbers = $derived(
		WINDFALL_BUCKETS.every(({ key }) => draft[key].trim() !== '' && Number.isInteger(numbers[key]) && numbers[key] >= 0 && numbers[key] <= 100)
	);
	const valid = $derived(wholeNumbers && total === 100);

	function startEditing() {
		const saved = q.data;
		if (!saved) return;
		draft = {
			savings: String(saved.savings),
			investments: String(saved.investments),
			guiltFree: String(saved.guiltFree),
			debt: String(saved.debt)
		};
		editing = true;
	}

	async function save() {
		if (!valid || saving) return;
		saving = true;
		try {
			let saved = false;
			await attempt(async () => {
				await saveWindfallSplit(db, numbers);
				saved = true;
			});
			if (saved) {
				await q.refresh();
				editing = false;
			}
		} finally {
			saving = false;
		}
	}
</script>

<div class="rounded-xl border border-vault-card-bd bg-vault-card px-[26px] py-5">
	<div class="mb-3.5 flex items-start justify-between">
		<div>
			<div class="eyebrow text-vault-textsub" style="letter-spacing: 0.15em;">Windfall Plan</div>
			<div class="font-display text-[16px] font-light text-vault-text">How to split unexpected income</div>
		</div>
		{#if !editing}
			<IconButton icon="pencil-square" label="Edit windfall plan" onclick={startEditing} disabled={!$editable || !q.data} />
		{:else}
			<div class="flex items-center gap-1">
				<Button variant="primary" size="sm" onclick={save} disabled={!valid || saving || !$editable}>Save</Button>
				<Button variant="ghost" size="sm" onclick={() => (editing = false)} disabled={saving}>Cancel</Button>
			</div>
		{/if}
	</div>

	{#if q.error}
		<p class="text-[12px] text-vault-red">{q.error}</p>
	{:else if q.data}
		<div class="flex gap-3">
			{#each WINDFALL_BUCKETS as bucket (bucket.key)}
				<div
					class="flex-1 rounded-[10px] px-4 py-3.5 text-center"
					style="background: {bucket.color}1f; border: 1px solid {bucket.color}4d;"
				>
					{#if editing}
						<TextField
							label={bucket.label}
							type="number"
							min={0}
							max={100}
							step={1}
							size="sm"
							suffix="%"
							bind:value={draft[bucket.key]}
							disabled={saving}
						/>
					{:else}
						<div class="font-display text-[24px] font-light" style="color: {bucket.color};">{q.data[bucket.key]}%</div>
						<div class="mt-1 text-[11px] text-vault-muted">{bucket.label}</div>
					{/if}
				</div>
			{/each}
		</div>

		{#if editing}
			<div class="mt-3 text-center text-xs {valid ? 'text-vault-accent' : 'text-vault-warm'}" aria-live="polite">
				{#if valid}
					✓ Splits add up to 100%
				{:else}
					Total: {total}% — must equal 100%
				{/if}
			</div>
		{:else}
			<p class="mt-3 text-center text-[11px] italic text-vault-muted">
				Applied to bonuses, tax refunds, gifts &amp; other windfalls
			</p>
		{/if}
	{/if}
</div>
