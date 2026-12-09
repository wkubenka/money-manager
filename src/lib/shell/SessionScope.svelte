<script lang="ts">
	import type { Snippet } from 'svelte';
	import { setSession } from '../app/sessionContext';
	import type { DocumentSession } from '../document/session';

	let { session, children }: { session: DocumentSession; children: Snippet } = $props();

	// Context must be set during component init, and the session only exists after the async bootstrap.
	// svelte-ignore state_referenced_locally
	setSession(session);
</script>

{@render children()}
