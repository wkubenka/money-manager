import { describe, expect, it } from 'vitest';
import { focusLeft, shown } from './focusLatch';

const container = (inside: object[]) => ({ contains: (n: unknown) => inside.includes(n as object) });

describe('focusLatch', () => {
	it('stays shown while the rule says so or focus is inside', () => {
		expect(shown(true, false, false)).toBe(true);
		expect(shown(false, true, false)).toBe(true);
		expect(shown(false, false, false)).toBe(false);
	});

	it('stays shown after focus leaves while it shows an error, so the message and the typed value stay', () => {
		expect(shown(false, false, true)).toBe(true);
	});

	it('focus has left when the next target is outside, or there is none', () => {
		const a = {};
		const b = {};
		const c = container([a]);
		expect(focusLeft(b as Node, c)).toBe(true);
		expect(focusLeft(null, c)).toBe(true);
		expect(focusLeft(a as Node, c)).toBe(false);
	});
});
