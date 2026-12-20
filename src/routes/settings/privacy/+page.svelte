<script lang="ts">
	import PageHeading from '$lib/ui/PageHeading.svelte';
</script>

<div class="max-w-2xl">
	<PageHeading title="Privacy Policy" subtitle="Last updated: December 20, 2026" />

	<div class="space-y-6 text-sm text-vault-textsub">
		<section>
			<h2 class="mb-2 text-lg font-medium text-vault-text">Your Data Stays in Your File</h2>
			<p>
				Astute Money is a desktop application. All of your financial data — spending plans, account
				balances, expenses, and personal details — is stored in the <code>.astute</code> file you choose,
				often on your own server. While the file is open, the app also keeps a working copy on your Mac.
				None of it is sent to us or to any other external server.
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
				Uninstalling the application does not delete your <code>.astute</code> file. To remove your data,
				delete that file, and delete the working copy on each Mac that opened it:
				<code>~/Library/Application Support/com.astutemoney.app/working</code>.
			</p>
		</section>

		<section>
			<h2 class="mb-2 text-lg font-medium text-vault-text">Updates</h2>
			<p>
				The application checks GitHub Releases for updates when it starts and every few hours. No
				personal data is sent during this process.
			</p>
		</section>
	</div>
</div>
