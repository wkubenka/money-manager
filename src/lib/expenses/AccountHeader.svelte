<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import Button from '../ui/Button.svelte';
	import Icon from '../ui/Icon.svelte';
	import TextField from '../ui/TextField.svelte';

	let {
		renaming,
		name = $bindable(),
		error,
		editable,
		busy,
		onrecurring,
		onimport,
		onrename,
		onsave,
		oncancel,
		ondelete
	}: {
		renaming: boolean;
		name: string;
		error?: string;
		editable: boolean;
		busy: boolean;
		/** Opens the recurring expenses; read-only files can look too. */
		onrecurring: () => void;
		/** Opens the import modal; until it exists the button is disabled. */
		onimport?: () => void;
		onrename: () => void;
		onsave: () => void;
		oncancel: () => void;
		ondelete: () => void;
	} = $props();

	let input = $state<HTMLInputElement>();
	const disabled = $derived(!editable || busy);

	// The input appears when renaming starts: focus it and select its text so typing replaces "New".
	$effect(() => {
		if (input) {
			input.focus();
			input.select();
		}
	});

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			onsave();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			oncancel();
		}
	}

	const itemClass =
		'flex cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-[12px] outline-none data-[highlighted]:bg-vault-card-hov';
</script>

<div class="flex items-start justify-end gap-2">
	{#if renaming}
		<div class="w-64 max-w-xs">
			<TextField
				size="sm"
				ariaLabel="Account name"
				bind:value={name}
				bind:inputRef={input}
				{error}
				{onkeydown}
				disabled={!editable}
			/>
		</div>
		<Button size="sm" variant="primary" onclick={onsave} {disabled}>Save</Button>
		<Button size="sm" variant="ghost" onclick={oncancel}>Cancel</Button>
	{:else}
		<Button size="sm" variant="ghost" onclick={onrecurring} disabled={busy}>
			<Icon name="arrow-path" class="size-3.5" />
			Recurring
		</Button>
		<Button size="sm" variant="ghost" onclick={onimport} disabled={!editable || busy || !onimport}>
			<Icon name="arrow-up-tray" class="size-3.5" />
			Import CSV
		</Button>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger
				{disabled}
				aria-label="Account actions"
				title="Account actions"
				class="inline-flex size-7 items-center justify-center rounded-md text-vault-textsub transition-colors hover:bg-vault-card-hov hover:text-vault-text disabled:cursor-not-allowed disabled:opacity-50"
			>
				<Icon name="ellipsis-horizontal" />
			</DropdownMenu.Trigger>
			<DropdownMenu.Portal>
				<DropdownMenu.Content
					align="end"
					sideOffset={4}
					class="z-50 min-w-44 rounded-lg border border-vault-card-bd bg-vault-card p-1"
				>
					<DropdownMenu.Item class="{itemClass} text-vault-text" onSelect={onrename}>
						<Icon name="pencil" class="size-3.5" />
						Rename account
					</DropdownMenu.Item>
					<DropdownMenu.Item class="{itemClass} text-vault-red" onSelect={ondelete}>
						<Icon name="trash" class="size-3.5" />
						Delete account
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Portal>
		</DropdownMenu.Root>
	{/if}
</div>
