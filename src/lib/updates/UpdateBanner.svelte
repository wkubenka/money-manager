<script lang="ts">
	import Button from '../ui/Button.svelte';
	import type { UpdateController, UpdateState } from './updateController';
	import { ACTION_LABELS, bannerView, type BannerAction } from './updateText';

	let { controller }: { controller: UpdateController } = $props();

	let state = $state<UpdateState>({ kind: 'none' });
	$effect(() => controller.state.subscribe((s) => (state = s)));
	const view = $derived(bannerView(state));

	function run(action: BannerAction) {
		if (action === 'later') controller.later();
		else void controller.updateAndRestart();
	}
</script>

{#if view}
	<div class="flex items-center justify-between gap-4 border-b border-vault-card-bd bg-vault-card px-6 py-3 text-[13px] text-vault-warm">
		<p role="status">{view.message}</p>
		<div class="flex gap-2">
			{#each view.actions as action (action)}
				<Button variant={action === 'update' ? 'primary' : 'default'} disabled={view.busy} onclick={() => run(action)}>
					{ACTION_LABELS[action]}
				</Button>
			{/each}
		</div>
	</div>
{/if}
