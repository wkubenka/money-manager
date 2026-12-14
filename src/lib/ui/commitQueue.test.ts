import { describe, expect, it } from 'vitest';
import { commitQueue } from './commitQueue';

function gate() {
	let open!: () => void;
	const opened = new Promise<void>((resolve) => (open = resolve));
	return { opened, open };
}

/** Lets awaited promises settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('commitQueue', () => {
	it('runs at once when nothing is running', async () => {
		let runs = 0;
		const request = commitQueue(async () => {
			runs++;
		});
		await request();
		await request();
		expect(runs).toBe(2);
	});

	it('a request during a run runs once more afterwards, however many came, and sees the latest state', async () => {
		let value = 'a';
		const seen: string[] = [];
		const gates = [gate(), gate(), gate()];
		const request = commitQueue(async () => {
			seen.push(value);
			await gates[seen.length - 1].opened;
		});
		const first = request();
		value = 'b';
		void request();
		value = 'c';
		void request();
		await settle();
		expect(seen).toEqual(['a']);
		gates[0].open();
		await settle();
		expect(seen).toEqual(['a', 'c']);
		gates[1].open();
		await first;
		expect(seen).toEqual(['a', 'c']);
	});

	it('a request made while the extra run is going runs once more after it', async () => {
		const seen: number[] = [];
		const gates = [gate(), gate(), gate()];
		const request = commitQueue(async () => {
			seen.push(seen.length);
			await gates[seen.length - 1].opened;
		});
		const first = request();
		void request();
		gates[0].open();
		await settle();
		void request();
		gates[1].open();
		await settle();
		gates[2].open();
		await first;
		expect(seen).toEqual([0, 1, 2]);
	});

	it('a run that throws rejects its caller and leaves the queue usable', async () => {
		let fail = true;
		let runs = 0;
		const request = commitQueue(async () => {
			runs++;
			if (fail) throw new Error('disk full');
		});
		await expect(request()).rejects.toThrow('disk full');
		fail = false;
		await request();
		expect(runs).toBe(2);
	});
});
