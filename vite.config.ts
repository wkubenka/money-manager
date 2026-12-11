import { defineConfig } from 'vitest/config';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
	plugins: [tailwindcss(), sveltekit()],
	// Tests run in node but must compile and run Svelte runes for the client ($effect is a no-op on the server).
	environments: process.env.VITEST
		? { ssr: { consumer: 'client', resolve: { conditions: ['browser'], externalConditions: ['browser'] } } }
		: undefined,
	clearScreen: false,
	server: {
		port: 1420,
		strictPort: true,
		host: host || '127.0.0.1',
		hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
		watch: { ignored: ['**/src-tauri/**'] }
	},
	test: {
		environment: 'node',
		include: ['src/**/*.test.ts']
	}
});
