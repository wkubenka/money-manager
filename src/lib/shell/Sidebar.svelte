<script lang="ts">
	import { page } from '$app/state';
	import { localEdits } from '../app/localEdits';
	import { getSession } from '../app/sessionContext';
	import { DocumentChangedError } from '../document/errors';
	import type { OpenView } from '../document/sessionTypes';
	import Icon from '../ui/Icon.svelte';
	import StatusIndicator from './StatusIndicator.svelte';

	let { view }: { view: OpenView } = $props();
	const session = getSession();

	let hasDebt = $state(false);

	// Re-runs when the data reloads (`version`), when a different file opens (`targetPath`) and after local edits.
	$effect(() => {
		void view.version;
		void view.targetPath;
		// Also after this window's own account adds and removes.
		void $localEdits;
		let live = true;
		session.db
			.select("SELECT EXISTS(SELECT 1 FROM net_worth_accounts WHERE category = 'debt') AS has_debt")
			.then((rows) => {
				if (live) hasDebt = Number(rows[0]?.has_debt) === 1;
			})
			.catch((e) => {
				// Another file opened before the check ran: the effect runs again for it.
				if (e instanceof DocumentChangedError) return;
				console.error('Astute Money: could not check for debt accounts.', e);
			});
		return () => {
			live = false;
		};
	});

	type Item = { label: string; icon: string; href: string };
	type Group = { heading?: string; items: Item[] };

	const groups: Group[] = $derived([
		{ items: [{ label: 'Dashboard', icon: 'squares-2x2', href: '/' }] },
		{
			heading: 'Plan',
			items: [
				{ label: 'Spending Plans', icon: 'queue-list', href: '/spending-plans' },
				...(hasDebt ? [{ label: 'Debt Payoff', icon: 'clock', href: '/debt-payoff' }] : [])
			]
		},
		{
			heading: 'Track',
			items: [
				{ label: 'Net Worth', icon: 'arrow-trending-up', href: '/net-worth' },
				{ label: 'Expenses', icon: 'credit-card', href: '/expenses' }
			]
		}
	]);

	function current(href: string): boolean {
		const path = page.url.pathname;
		return href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
	}
	const settingsCurrent = $derived(page.url.pathname.startsWith('/settings'));
</script>

<aside class="flex h-screen w-[232px] shrink-0 flex-col border-r border-vault-sidebar-bd bg-vault-sidebar">
	<div class="border-b border-vault-sidebar-bd px-6 pt-7 pb-5">
		<a href="/" class="block leading-none">
			<div class="font-serif text-[22px] leading-none font-normal text-vault-accent italic">Astute</div>
			<div class="mt-[3px] text-[9px] tracking-[0.2em] text-vault-muted">MONEY</div>
		</a>
	</div>

	<nav class="flex-1 overflow-y-auto py-4">
		{#each groups as group (group.heading ?? 'main')}
			<div class="mb-1">
				{#if group.heading}
					<div class="px-6 pt-2.5 pb-1 text-[9px] font-semibold tracking-[0.14em] text-vault-muted uppercase">
						{group.heading}
					</div>
				{/if}
				{#each group.items as item (item.href)}
					{@const active = current(item.href)}
					<a
						href={item.href}
						aria-current={active ? 'page' : undefined}
						class="group flex w-full items-center gap-[11px] border-l-2 px-6 py-2.5 transition-all {active
							? 'border-vault-accent bg-[color-mix(in_srgb,var(--color-vault-accent)_15%,transparent)]'
							: 'border-transparent hover:bg-vault-card-hov'}"
					>
						<Icon name={item.icon} class="size-4 {active ? 'text-vault-accent' : 'text-vault-muted'}" />
						<span class="text-[13px] {active ? 'font-semibold text-vault-text' : 'font-normal text-vault-textsub'}">
							{item.label}
						</span>
						{#if active}
							<span class="ml-auto block size-[5px] rounded-full bg-vault-accent"></span>
						{/if}
					</a>
				{/each}
			</div>
		{/each}
	</nav>

	<StatusIndicator {view} />

	<a
		href="/settings/file"
		aria-current={settingsCurrent ? 'page' : undefined}
		class="flex items-center gap-2.5 border-t border-vault-sidebar-bd px-6 py-4 transition-colors hover:bg-vault-card-hov"
	>
		<Icon name="cog-6-tooth" class="size-4 {settingsCurrent ? 'text-vault-accent' : 'text-vault-muted'}" />
		<span class="text-[13px] text-vault-textsub">Settings</span>
	</a>
</aside>
