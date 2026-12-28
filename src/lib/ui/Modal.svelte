<script lang="ts">
	import { Dialog } from 'bits-ui';
	import type { Snippet } from 'svelte';

	let {
		open = $bindable(),
		eyebrow,
		title,
		description,
		children,
		actions,
		size = 'default',
		dismissible = true,
		onescape,
		onclose
	}: {
		open: boolean;
		eyebrow?: string;
		title: string;
		description?: string;
		children?: Snippet;
		actions: Snippet;
		size?: 'default' | 'wide';
		/** When false, Escape and a click on the backdrop do not close the dialog. */
		dismissible?: boolean;
		/** Asked first when Escape is pressed anywhere: true means it was dealt with, and the dialog stays open. */
		onescape?: () => boolean;
		/** Called when the dialog closes by Escape, the X or the backdrop. */
		onclose?: () => void;
	} = $props();
</script>

<!-- bits-ui traps focus inside, moves it into the dialog on open, restores it on close, and closes on Escape. -->
<Dialog.Root
	bind:open
	onOpenChange={(value) => {
		if (!value) onclose?.();
	}}
>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-40 bg-black/60" />
		<Dialog.Content
			escapeKeydownBehavior={dismissible ? 'close' : 'ignore'}
			onEscapeKeydown={(event) => {
				if (onescape?.()) event.preventDefault();
			}}
			interactOutsideBehavior={dismissible ? 'close' : 'ignore'}
			class="fixed top-1/2 left-1/2 z-50 {size === 'wide' ? 'w-[760px]' : 'w-[440px]'} max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-vault-card-bd bg-vault-card p-6"
		>
			{#if eyebrow}
				<div class="eyebrow mb-1.5" style="letter-spacing: 0.15em;">{eyebrow}</div>
			{/if}
			<Dialog.Title class="font-display text-[20px] leading-tight text-vault-text">{title}</Dialog.Title>
			{#if description}
				<Dialog.Description class="mt-2 text-[13px] text-vault-textsub">{description}</Dialog.Description>
			{/if}
			{#if children}
				{@render children()}
			{/if}
			<div class="mt-5 flex justify-end gap-2">
				{@render actions()}
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
