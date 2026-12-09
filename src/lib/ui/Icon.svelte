<script lang="ts">
	// Icons load lazily by name so the bundle splits them instead of shipping every heroicon up front.
	const icons = import.meta.glob('/node_modules/heroicons/24/outline/*.svg', {
		query: '?raw',
		import: 'default'
	}) as Record<string, () => Promise<string>>;

	let { name, class: className = 'size-4' }: { name: string; class?: string } = $props();

	let svg = $state('');

	$effect(() => {
		const load = icons[`/node_modules/heroicons/24/outline/${name}.svg`];
		let live = true;
		if (load) {
			load().then((raw) => {
				if (live) svg = raw.replace('<svg ', `<svg class="${className}" `);
			});
		}
		return () => {
			live = false;
		};
	});
</script>

<!-- Heroicons are static, trusted package assets and are aria-hidden; the owning control carries the label. -->
<!-- eslint-disable-next-line svelte/no-at-html-tags -->
{@html svg}
