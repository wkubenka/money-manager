<script lang="ts">
	let { message, ondismiss }: { message: string | null; ondismiss: () => void } = $props();

	$effect(() => {
		if (message === null) return;
		const timer = setTimeout(ondismiss, 4000);
		return () => clearTimeout(timer);
	});
</script>

{#if message !== null}
	<div
		role="status"
		class="fixed right-6 bottom-6 z-50 rounded-md border border-vault-card-bd bg-vault-card px-4 py-2.5 text-[13px] text-vault-text shadow-lg"
	>
		{message}
	</div>
{/if}
