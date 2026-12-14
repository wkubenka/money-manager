import { describe, expect, it } from 'vitest';
import { draftCommits, type DraftCommits } from './draftCommits';

interface Fields {
	a: string;
	b: string;
}

function gate() {
	let open!: () => void;
	const opened = new Promise<void>((resolve) => (open = resolve));
	return { opened, open };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** An editor whose draft starts filled with `stored`; `save` records each write and can fail or wait. */
function editor(stored: Fields) {
	const state = {
		draft: { ...stored },
		stored: { ...stored },
		writes: [] as Fields[],
		fail: false,
		unchanged: 0,
		hold: null as ReturnType<typeof gate> | null
	};
	const commits: DraftCommits<Fields> = draftCommits<Fields>({
		filled: { ...stored },
		getDraft: () => ({ ...state.draft }),
		setDraft: (d) => (state.draft = d),
		refill: (draft, filled, next) => ({
			a: draft.a === filled.a ? next.a : draft.a,
			b: draft.b === filled.b ? next.b : draft.b
		}),
		changed: (d, f) => d.a !== f.a || d.b !== f.b,
		onUnchanged: () => state.unchanged++,
		save: async (d) => {
			if (state.hold) await state.hold.opened;
			if (state.fail) return false;
			state.writes.push(d);
			state.stored = { ...d };
			return true;
		},
		// The reload after a write comes back through reload(), as the profile effect does.
		afterSave: (): void => commits.reload({ ...state.stored })
	});
	return { state, commits };
}

describe('draftCommits', () => {
	it('saves a changed draft, which then counts as filled, so committing again writes nothing', async () => {
		const { state, commits } = editor({ a: '1', b: '1' });
		state.draft.a = '2';
		await commits.commit();
		expect(state.writes).toEqual([{ a: '2', b: '1' }]);
		await commits.commit();
		expect(state.writes).toHaveLength(1);
		expect(state.unchanged).toBe(1);
	});

	it('an unchanged draft is skipped', async () => {
		const { state, commits } = editor({ a: '1', b: '1' });
		await commits.commit();
		expect(state.writes).toEqual([]);
		expect(state.unchanged).toBe(1);
	});

	it('a commit asked for during a save runs once more afterwards, with the latest draft', async () => {
		const { state, commits } = editor({ a: '1', b: '1' });
		state.hold = gate();
		state.draft.a = '2';
		const first = commits.commit();
		state.draft.b = '3';
		void commits.commit();
		state.draft.b = '4';
		void commits.commit();
		await settle();
		const held = state.hold;
		state.hold = null;
		held.open();
		await first;
		expect(state.writes).toEqual([
			{ a: '2', b: '1' },
			{ a: '2', b: '4' }
		]);
		expect(state.draft).toEqual({ a: '2', b: '4' });
	});

	it('a failed save keeps what was last filled, so the next commit still sees the change', async () => {
		const { state, commits } = editor({ a: '1', b: '1' });
		state.draft.a = '2';
		state.fail = true;
		await commits.commit();
		expect(state.writes).toEqual([]);
		state.fail = false;
		await commits.commit();
		expect(state.writes).toEqual([{ a: '2', b: '1' }]);
		expect(state.unchanged).toBe(0);
	});

	it('a reload refills only the fields nobody typed in', () => {
		const { state, commits } = editor({ a: '1', b: '1' });
		state.draft.a = '5';
		commits.reload({ a: '9', b: '9' });
		expect(state.draft).toEqual({ a: '5', b: '9' });
		// The typed field still counts as changed against the reloaded value.
		commits.reload({ a: '8', b: '8' });
		expect(state.draft).toEqual({ a: '5', b: '8' });
	});

	it('typing during a save survives the reload that follows it', async () => {
		const { state, commits } = editor({ a: '1', b: '1' });
		state.hold = gate();
		state.draft.a = '2';
		const saving = commits.commit();
		await settle();
		state.draft.b = '7';
		const held = state.hold;
		state.hold = null;
		held.open();
		await saving;
		expect(state.writes).toEqual([{ a: '2', b: '1' }]);
		expect(state.draft).toEqual({ a: '2', b: '7' });
		await commits.commit();
		expect(state.writes.at(-1)).toEqual({ a: '2', b: '7' });
	});
});
