<script lang="ts">
	import { attempt } from '../app/fileActions';
	import { getSession } from '../app/sessionContext';
	import { fileLabel } from '../document/naming';

	let { targetPath, otherComputer }: { targetPath: string; otherComputer: string | null } = $props();
	const session = getSession();

	let busy = $state(false);

	async function resolve(choice: 'theirs' | 'mine') {
		busy = true;
		try {
			await attempt(() => session.resolveConflict(choice));
		} finally {
			busy = false;
		}
	}

	const choiceClass =
		'flex flex-col items-start rounded-md border border-vault-card-bd bg-vault-card px-4 py-3 text-left transition-colors hover:bg-vault-card-hov disabled:cursor-not-allowed disabled:opacity-50';
</script>

<div role="main" class="flex min-h-full flex-col items-center justify-center gap-6 p-10 text-center">
	<p class="max-w-md text-[15px] text-vault-text">
		{fileLabel(targetPath)} was changed on {otherComputer ?? 'another Mac'} while this Mac had unsaved changes.
	</p>
	<div class="flex gap-3">
		<button type="button" class={choiceClass} disabled={busy} onclick={() => resolve('theirs')}>
			<span class="text-[13px] font-medium text-vault-text">Use theirs</span>
			<span class="text-[12px] text-vault-textsub">Your changes are kept as a copy</span>
		</button>
		<button type="button" class={choiceClass} disabled={busy} onclick={() => resolve('mine')}>
			<span class="text-[13px] font-medium text-vault-text">Keep mine</span>
			<span class="text-[12px] text-vault-textsub">Theirs is kept as a copy</span>
		</button>
	</div>
</div>
