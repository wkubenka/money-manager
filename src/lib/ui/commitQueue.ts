/**
 * Runs `run` one at a time. A request made while it runs runs it once more afterwards, however many requests came
 * meanwhile, so that run sees the latest state (the draft as it is then). The first caller's promise settles when
 * the runs are done; a request made meanwhile resolves at once. A run that throws rejects that promise, drops any
 * pending request, and leaves the queue ready for the next one.
 */
export function commitQueue(run: () => Promise<void>): () => Promise<void> {
	let running = false;
	let again = false;
	return async function request(): Promise<void> {
		if (running) {
			again = true;
			return;
		}
		running = true;
		try {
			do {
				again = false;
				await run();
			} while (again);
		} finally {
			running = false;
			again = false;
		}
	};
}
