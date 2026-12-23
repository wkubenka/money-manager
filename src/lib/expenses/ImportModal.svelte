<script lang="ts">
	import { open as pickFile } from '@tauri-apps/plugin-dialog';
	import { attempt } from '../app/fileActions';
	import type { Db } from '../db/types';
	import { TauriFileStore } from '../files/tauriFileStore';
	import { rawDollars } from '../format/money';
	import { CATEGORY } from '../spending/category';
	import Button from '../ui/Button.svelte';
	import Icon from '../ui/Icon.svelte';
	import Modal from '../ui/Modal.svelte';
	import { csvSizeError, decodeCsvBytes } from './csv/readCsvFile';
	import { buildReview, importReviewed, type ImportReview } from './csv/importReview';
	import {
		chosen,
		listedRows,
		selectEverything,
		setListed,
		setMatch,
		type ImportSelection
	} from './csv/importSelection';
	import { CSV_UNREADABLE, parseBankCsv } from './csv/parseBankCsv';
	import { importButtonText, importCountsText } from './expensesView';

	let {
		open = $bindable(),
		db,
		accountId,
		accountName,
		editable,
		onimported
	}: {
		open: boolean;
		db: Db;
		accountId: number;
		accountName: string;
		editable: boolean;
		/** Called after a successful import, with how many rows the re-check skipped. */
		onimported: (skipped: number) => void | Promise<void>;
	} = $props();

	const files = new TauriFileStore();

	let fileName = $state<string | null>(null);
	let parsing = $state(false);
	let importing = $state(false);
	let dragging = $state(false);
	let feedback = $state<string | null>(null);
	let review = $state<ImportReview | null>(null);
	let selection = $state<ImportSelection>({ rowOn: [], matchOn: [], unmatchedOn: [] });
	/** Bumped by every reset so a file still being read when the modal closes never fills it in again. */
	let generation = 0;

	const hasReview = $derived(review !== null && (review.newRows.length > 0 || review.matches.length > 0));
	/** The New transactions table: the new rows, plus the bank rows of unticked matches. */
	const listed = $derived(review ? listedRows(review, selection) : []);
	const matchedCount = $derived(selection.matchOn.filter(Boolean).length);
	const selectedCount = $derived(listed.filter((row) => row.on).length + matchedCount);
	const allRowsOn = $derived(listed.length > 0 && listed.every((row) => row.on));

	/** Cancel, Escape, the X, the backdrop and a finished import all end here: nothing of the file is kept. */
	function reset() {
		generation++;
		fileName = null;
		parsing = false;
		dragging = false;
		feedback = null;
		review = null;
	}

	function cancel() {
		reset();
		open = false;
	}

	async function load(name: string, read: () => Promise<string | { error: string }>) {
		const mine = ++generation;
		fileName = name;
		review = null;
		feedback = null;
		parsing = true;
		try {
			let parsed: Awaited<ReturnType<typeof parseBankCsv>>;
			try {
				const text = await read();
				if (mine !== generation) return;
				if (typeof text !== 'string') {
					feedback = text.error;
					return;
				}
				parsed = await parseBankCsv(text);
			} catch {
				// Reading, decoding or parsing failed (a directory dropped, a file that vanished): never show raw error text.
				if (mine === generation) feedback = CSV_UNREADABLE;
				return;
			}
			if (mine !== generation) return;
			if (!parsed.ok) {
				feedback = parsed.feedback;
				return;
			}
			let built: ImportReview | null = null;
			// A database read: failures go through the app's usual error path, not the amber box.
			await attempt(async () => {
				built = await buildReview(db, accountId, parsed);
			});
			if (mine !== generation || built === null) return;
			const done: ImportReview = built;
			feedback = done.feedback;
			if (done.newRows.length > 0 || done.matches.length > 0) {
				review = done;
				selection = selectEverything(done);
			}
		} finally {
			if (mine === generation) parsing = false;
		}
	}

	async function browse() {
		if (parsing || importing) return;
		let path: string | string[] | null = null;
		try {
			path = await pickFile({
				multiple: false,
				directory: false,
				filters: [{ name: 'CSV', extensions: ['csv', 'txt', 'CSV'] }]
			});
		} catch {
			feedback = CSV_UNREADABLE;
			return;
		}
		if (typeof path !== 'string') return;
		const chosen = path;
		await load(chosen.split('/').pop() ?? chosen, async () => {
			const stat = await files.stat(chosen);
			const tooLarge = stat ? csvSizeError(stat.size) : null;
			if (tooLarge) return { error: tooLarge };
			return (await files.readText(chosen)) ?? { error: CSV_UNREADABLE };
		});
	}

	async function drop(event: DragEvent) {
		event.preventDefault();
		event.stopPropagation();
		dragging = false;
		const file = event.dataTransfer?.files?.[0];
		if (!file || parsing || importing) return;
		await load(file.name, async () => {
			const tooLarge = csvSizeError(file.size);
			if (tooLarge) return { error: tooLarge };
			return decodeCsvBytes(new Uint8Array(await file.arrayBuffer())) ?? { error: CSV_UNREADABLE };
		});
	}

	function dragover(event: DragEvent) {
		event.preventDefault();
		// The window refuses file drags; stopping here keeps the drop allowed over the zone.
		event.stopPropagation();
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
		dragging = true;
	}

	async function runImport() {
		const current = review;
		if (!current || importing || !editable || selectedCount === 0) return;
		importing = true;
		let skipped: number | null = null;
		try {
			await attempt(async () => {
				const { rows, matches } = chosen(current, selection);
				const result = await importReviewed(db, accountId, rows, matches);
				skipped = result.skipped;
			});
		} finally {
			importing = false;
		}
		if (skipped === null) return;
		reset();
		open = false;
		await onimported(skipped);
	}

	const boxClass = 'size-4 rounded border-vault-input-bd bg-vault-input accent-vault-accent';
	const thClass = 'eyebrow px-2 py-2 text-left text-vault-muted';
</script>

<Modal bind:open eyebrow="CSV import" title="Import expenses" size="wide" dismissible={!importing} onclose={reset}>
	{#snippet children()}
		<div class="mt-5 flex flex-col gap-4">
			{#if !hasReview}
				<div class="text-[13px] text-vault-textsub">
					Importing into <span class="font-medium text-vault-text">{accountName}</span>
				</div>
				<div>
					<div class="mb-2 text-[12px] text-vault-textsub">
						Upload a CSV file with columns for Date, Description, and Amount.
					</div>
					<button
						type="button"
						onclick={browse}
						ondragover={dragover}
						ondragleave={() => (dragging = false)}
						ondrop={drop}
						disabled={parsing || importing}
						class="block w-full cursor-pointer rounded-xl border border-dashed p-[18px] text-left transition disabled:cursor-not-allowed disabled:opacity-60 {dragging
							? 'border-vault-accent'
							: 'border-vault-input-bd'} bg-vault-input"
					>
						<span class="flex items-center gap-3">
							<Icon name="arrow-up-tray" class="size-5 text-vault-textsub" />
							<span class="min-w-0 flex-1">
								<span class="block text-[13px] text-vault-text">Choose a CSV file</span>
								<span class="block truncate text-[11px] text-vault-muted">
									{fileName ?? 'Drag and drop or click to browse'}
								</span>
							</span>
							<span class="text-[11px] font-semibold tracking-[0.06em] text-vault-accent">BROWSE</span>
						</span>
					</button>
				</div>
			{/if}

			<!-- Always present, so text inserted later is announced. -->
			<div role="status" aria-live="polite" class="flex flex-col gap-4">
				{#if parsing && !hasReview}
					<div class="text-[12px] text-vault-textsub">Uploading and parsing...</div>
				{/if}
				{#if feedback}
					<div class="flex items-center gap-2 rounded-lg border border-vault-warm/25 bg-vault-warm/8 px-3.5 py-2.5">
						<Icon name="exclamation-triangle" class="size-4 shrink-0 text-vault-warm" />
						<span class="text-[12px] text-vault-warm">{feedback}</span>
					</div>
				{/if}
			</div>

			{#if review && hasReview}
				<div aria-live="polite" class="text-[12px] text-vault-textsub">
					{importCountsText(matchedCount, listed.length)}
				</div>

				{#if review.matches.length > 0}
					<div class="flex flex-col gap-2">
						<div class="eyebrow text-vault-muted">Matched to your entries</div>
						<div class="max-h-48 overflow-y-auto rounded-xl border border-vault-card-bd">
							<table class="w-full">
								<thead class="sticky top-0 bg-vault-card-hov">
									<tr>
										<th class="w-8 p-2"></th>
										<th class={thClass}>Your entry</th>
										<th class="w-6 p-2"></th>
										<th class={thClass}>CSV transaction</th>
										<th class="{thClass} text-right">Amount</th>
									</tr>
								</thead>
								<tbody>
									{#each review.matches as match, i (match.expenseId)}
										{@const on = selection.matchOn[i]}
										<tr class="border-t border-vault-card-bd">
											<td class="p-2">
												<input
													type="checkbox"
													checked={on}
													onchange={(e) => (selection = setMatch(selection, i, e.currentTarget.checked))}
													aria-label="Match {match.expenseMerchant} {match.expenseDate} to {match.row.merchant} {match.row.date}"
													class={boxClass}
												/>
											</td>
											<td class="max-w-32 truncate p-2 {on ? '' : 'opacity-50'}">
												<span class="text-[12px] text-vault-text">{match.expenseMerchant}</span>
												<span class="ml-1 text-[10px] text-vault-muted">{match.expenseDate}</span>
											</td>
											{#if on}
												<td class="p-2 text-center">
													<Icon name="arrow-right" class="inline size-3 text-vault-muted" />
												</td>
												<td class="max-w-32 truncate p-2">
													<span class="text-[12px] text-vault-text">{match.row.merchant}</span>
													<span class="ml-1 text-[10px] text-vault-muted">{match.row.date}</span>
												</td>
											{:else}
												<td colspan="2" class="p-2 text-[11px] text-vault-textsub">
													Not a match: listed under New transactions
												</td>
											{/if}
											<td class="p-2 text-right text-[12px] font-medium text-vault-text {on ? '' : 'opacity-50'}">
												{rawDollars(match.row.cents, 2)}
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					</div>
				{/if}

				{#if listed.length > 0}
					<div class="flex flex-col gap-2">
						{#if review.matches.length > 0}
							<div class="eyebrow text-vault-muted">New transactions</div>
						{/if}
						<div class="max-h-96 overflow-y-auto rounded-xl border border-vault-card-bd">
							<table class="w-full">
								<thead class="sticky top-0 bg-vault-card-hov">
									<tr>
										<th class="w-8 p-2 text-left">
											<input
												type="checkbox"
												checked={allRowsOn}
												onchange={(e) => (selection = setListed(selection, listed, e.currentTarget.checked))}
												aria-label="Select all new transactions"
												class={boxClass}
											/>
										</th>
										<th class={thClass}>Date</th>
										<th class={thClass}>Merchant</th>
										<th class="{thClass} text-right">Amount</th>
										<th class={thClass}>Category</th>
									</tr>
								</thead>
								<tbody>
									{#each listed as item (item.key)}
										{@const row = item.row}
										<tr class="border-t border-vault-card-bd {item.on ? '' : 'opacity-50'}">
											<td class="p-2">
												<input
													type="checkbox"
													checked={item.on}
													onchange={(e) => (selection = setListed(selection, [item], e.currentTarget.checked))}
													aria-label="Import {row.merchant} {row.date}"
													class={boxClass}
												/>
											</td>
											<td class="p-2 text-[12px] text-vault-textsub">{row.date}</td>
											<td class="max-w-48 truncate p-2 text-[12px] text-vault-text">{row.merchant}</td>
											<td class="p-2 text-right text-[12px] font-medium text-vault-text">
												{rawDollars(row.cents, 2)}
											</td>
											<td class="p-2">
												{#if row.category}
													{@const meta = CATEGORY[row.category]}
													<span
														class="rounded-[5px] px-2 py-[3px] text-[10px]"
														style="background: color-mix(in srgb, {meta.color} 14%, transparent); color: {meta.color};"
													>
														{meta.label}
													</span>
												{:else}
													<span
														class="rounded-[5px] bg-vault-muted/15 px-2 py-[3px] text-[10px] text-vault-muted"
													>
														Uncategorized
													</span>
												{/if}
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					</div>
				{/if}
			{/if}
		</div>
	{/snippet}
	{#snippet actions()}
		<Button variant="ghost" onclick={cancel} disabled={importing}>Cancel</Button>
		{#if hasReview}
			<Button variant="primary" onclick={runImport} disabled={!editable || importing || selectedCount === 0}>
				{importButtonText(selectedCount)}
			</Button>
		{/if}
	{/snippet}
</Modal>
