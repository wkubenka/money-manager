<script lang="ts">
	import PageHeading from '$lib/ui/PageHeading.svelte';
</script>

<div class="max-w-2xl">
	<PageHeading title="Privacy Policy" subtitle="Last updated: March 8, 2026" />

	<div class="space-y-6 text-sm text-vault-textsub">
		<section>
			<h2 class="mb-2 text-lg font-medium text-vault-text">Your Data Stays on Your Device</h2>
			<p>
				Astute Money is a desktop application. All of your financial data — spending plans, account
				balances, expenses, and personal details — is stored locally on your computer in a SQLite database.
				Nothing is sent to external servers.
			</p>
		</section>

		<section>
			<h2 class="mb-2 text-lg font-medium text-vault-text">What We Don't Do</h2>
			<ul class="list-disc space-y-1 pl-5">
				<li>We do not collect or transmit your personal data.</li>
				<li>We do not use analytics, tracking, or telemetry.</li>
				<li>We do not share your data with third parties.</li>
				<li>We do not require an account or login.</li>
			</ul>
		</section>

		<section>
			<h2 class="mb-2 text-lg font-medium text-vault-text">Removing Your Data</h2>
			<p>
				Since all data is stored locally, uninstalling the application removes everything. You can also
				delete the application's data directory to remove all stored information.
			</p>
		</section>

		<section>
			<h2 class="mb-2 text-lg font-medium text-vault-text">Updates</h2>
			<p>
				The application checks for updates via GitHub Releases. No personal data is sent during this
				process.
			</p>
		</section>
	</div>
</div>
