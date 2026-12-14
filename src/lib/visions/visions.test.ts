import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TOO_LONG } from '../forms/fields';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import {
	addCategory,
	addVision,
	checkVisionText,
	loadVisionBoard,
	removeCategory,
	removeVision,
	renameCategory,
	reorderCategories,
	reorderVisions,
	updateVision,
	VisionRuleError
} from './visions';

let db: NodeDbDriver;
let dispose: () => Promise<void>;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
});
afterEach(async () => {
	await dispose();
});

const VISION_GONE = "This vision isn't in this file any more.";
const CATEGORY_GONE = "This category isn't in this file any more.";
const VISIONS_NOT_IN_LIST = "Those visions aren't all in this list.";
const CATEGORIES_NOT_ON_BOARD = "Those categories aren't all on the board.";

const texts = (list: { text: string }[]) => list.map((v) => v.text);

describe('loadVisionBoard', () => {
	it('is empty for a new file', async () => {
		expect(await loadVisionBoard(db)).toEqual({ categories: [], uncategorized: [] });
	});

	it('lists categories and visions in order, with uncategorized separate', async () => {
		const travel = await addCategory(db, 'Travel');
		const home = await addCategory(db, 'Home');
		await addVision(db, home, 'A garden');
		await addVision(db, travel, 'Japan');
		await addVision(db, travel, 'Italy');
		await addVision(db, null, 'Free time');
		const board = await loadVisionBoard(db);
		expect(board.categories.map((c) => c.name)).toEqual(['Travel', 'Home']);
		expect(texts(board.categories[0].visions)).toEqual(['Japan', 'Italy']);
		expect(texts(board.categories[1].visions)).toEqual(['A garden']);
		expect(texts(board.uncategorized)).toEqual(['Free time']);
		expect(board.categories[0].visions[0].categoryId).toBe(travel);
		expect(board.uncategorized[0].categoryId).toBeNull();
	});

	it('breaks sort order ties by id', async () => {
		await db.execute("INSERT INTO rich_life_vision_categories (name, sort_order) VALUES ('B', 1), ('A', 1)");
		await db.execute("INSERT INTO rich_life_visions (text, sort_order) VALUES ('two', 0), ('one', 0)");
		const board = await loadVisionBoard(db);
		expect(board.categories.map((c) => c.name)).toEqual(['B', 'A']);
		expect(texts(board.uncategorized)).toEqual(['two', 'one']);
	});

	it('puts a vision whose category is missing in uncategorized', async () => {
		await db.execute('PRAGMA foreign_keys = OFF');
		await db.execute(
			"INSERT INTO rich_life_visions (rich_life_vision_category_id, text, sort_order) VALUES (999, 'Orphan', 1)"
		);
		await db.execute('PRAGMA foreign_keys = ON');
		const board = await loadVisionBoard(db);
		expect(texts(board.uncategorized)).toEqual(['Orphan']);
	});
});

describe('categories', () => {
	it('adds a category', async () => {
		const id = await addCategory(db, 'Travel');
		const board = await loadVisionBoard(db);
		expect(board.categories).toEqual([{ id, name: 'Travel', sortOrder: 1, visions: [] }]);
	});

	it('the first category and vision get sort order 1', async () => {
		const c = await addCategory(db, 'Travel');
		const v = await addVision(db, c, 'Japan');
		const u = await addVision(db, null, 'Free time');
		const board = await loadVisionBoard(db);
		expect(board.categories[0].sortOrder).toBe(1);
		expect(board.categories[0].visions.find((x) => x.id === v)?.sortOrder).toBe(1);
		expect(board.uncategorized.find((x) => x.id === u)?.sortOrder).toBe(1);
	});

	it('numbers later categories after the highest', async () => {
		await addCategory(db, 'A');
		await addCategory(db, 'B');
		const board = await loadVisionBoard(db);
		expect(board.categories.map((c) => c.sortOrder)).toEqual([1, 2]);
	});

	it('renames a category', async () => {
		const id = await addCategory(db, 'Travel');
		await renameCategory(db, id, 'Adventure');
		expect((await loadVisionBoard(db)).categories[0].name).toBe('Adventure');
	});

	it('removing a category leaves its visions uncategorized', async () => {
		const c = await addCategory(db, 'Travel');
		await addVision(db, c, 'Japan');
		await removeCategory(db, c);
		const board = await loadVisionBoard(db);
		expect(board.categories).toEqual([]);
		expect(texts(board.uncategorized)).toEqual(['Japan']);
		expect(board.uncategorized[0].categoryId).toBeNull();
	});

	it('reorders categories with 0-based positions', async () => {
		const a = await addCategory(db, 'A');
		const b = await addCategory(db, 'B');
		const c = await addCategory(db, 'C');
		await reorderCategories(db, [c, a, b]);
		const board = await loadVisionBoard(db);
		expect(board.categories.map((x) => x.name)).toEqual(['C', 'A', 'B']);
		expect(board.categories.map((x) => x.sortOrder)).toEqual([0, 1, 2]);
	});

	it('a category reorder with an unknown or duplicate id is refused, and nothing changes', async () => {
		const a = await addCategory(db, 'A');
		const b = await addCategory(db, 'B');
		await expect(reorderCategories(db, [b, 999])).rejects.toThrow(CATEGORIES_NOT_ON_BOARD);
		await expect(reorderCategories(db, [b, b])).rejects.toThrow(CATEGORIES_NOT_ON_BOARD);
		const board = await loadVisionBoard(db);
		expect(board.categories.map((x) => x.id)).toEqual([a, b]);
		expect(board.categories.map((x) => x.sortOrder)).toEqual([1, 2]);
	});
});

describe('visions', () => {
	it('visions are numbered per list', async () => {
		const a = await addCategory(db, 'A');
		const b = await addCategory(db, 'B');
		await addVision(db, a, 'a1');
		await addVision(db, a, 'a2');
		await addVision(db, b, 'b1');
		await addVision(db, null, 'u1');
		await addVision(db, null, 'u2');
		const board = await loadVisionBoard(db);
		expect(board.categories[0].visions.map((v) => v.sortOrder)).toEqual([1, 2]);
		expect(board.categories[1].visions.map((v) => v.sortOrder)).toEqual([1]);
		expect(board.uncategorized.map((v) => v.sortOrder)).toEqual([1, 2]);
	});

	it('stores the text it is given', async () => {
		const id = await addVision(db, null, 'Free time');
		await updateVision(db, id, 'More free time');
		expect(texts((await loadVisionBoard(db)).uncategorized)).toEqual(['More free time']);
	});

	it('removes a vision', async () => {
		const id = await addVision(db, null, 'Free time');
		await removeVision(db, id);
		expect((await loadVisionBoard(db)).uncategorized).toEqual([]);
	});

	it('adding to a category that is gone is refused, and nothing is inserted', async () => {
		await expect(addVision(db, 999, 'Lost')).rejects.toThrow(CATEGORY_GONE);
		const rows = await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM rich_life_visions');
		expect(rows[0].n).toBe(0);
	});

	it('reorders visions within a category and within uncategorized', async () => {
		const c = await addCategory(db, 'A');
		const a1 = await addVision(db, c, 'a1');
		const a2 = await addVision(db, c, 'a2');
		const u1 = await addVision(db, null, 'u1');
		const u2 = await addVision(db, null, 'u2');
		await reorderVisions(db, c, [a2, a1]);
		await reorderVisions(db, null, [u2, u1]);
		const board = await loadVisionBoard(db);
		expect(texts(board.categories[0].visions)).toEqual(['a2', 'a1']);
		expect(board.categories[0].visions.map((v) => v.sortOrder)).toEqual([0, 1]);
		expect(texts(board.uncategorized)).toEqual(['u2', 'u1']);
	});

	it('a reorder with an id from another list is refused, and nothing changes', async () => {
		const c = await addCategory(db, 'A');
		const a1 = await addVision(db, c, 'a1');
		const a2 = await addVision(db, c, 'a2');
		const u1 = await addVision(db, null, 'u1');
		await expect(reorderVisions(db, c, [a2, u1, a1])).rejects.toThrow(VISIONS_NOT_IN_LIST);
		await expect(reorderVisions(db, c, [a1, a1])).rejects.toThrow(VISIONS_NOT_IN_LIST);
		await expect(reorderVisions(db, null, [a1])).rejects.toThrow(VISIONS_NOT_IN_LIST);
		const board = await loadVisionBoard(db);
		expect(texts(board.categories[0].visions)).toEqual(['a1', 'a2']);
		expect(board.categories[0].visions.map((v) => v.sortOrder)).toEqual([1, 2]);
		expect(board.uncategorized[0].sortOrder).toBe(1);
	});

	it('treats a vision whose category is missing as uncategorized when reordering and adding', async () => {
		const u1 = await addVision(db, null, 'u1');
		await db.execute('PRAGMA foreign_keys = OFF');
		const orphan = (
			await db.execute(
				"INSERT INTO rich_life_visions (rich_life_vision_category_id, text, sort_order) VALUES (999, 'Orphan', 5)"
			)
		).lastInsertId;
		await db.execute('PRAGMA foreign_keys = ON');
		await addVision(db, null, 'u2');
		expect(texts((await loadVisionBoard(db)).uncategorized)).toEqual(['u1', 'Orphan', 'u2']);
		const board = await loadVisionBoard(db);
		const u2 = board.uncategorized[2].id;
		await reorderVisions(db, null, [orphan, u2, u1]);
		expect(texts((await loadVisionBoard(db)).uncategorized)).toEqual(['Orphan', 'u2', 'u1']);
	});

	it('a category reorder still owns only its own visions when a vision is orphaned', async () => {
		const c = await addCategory(db, 'A');
		const a1 = await addVision(db, c, 'a1');
		await db.execute('PRAGMA foreign_keys = OFF');
		const orphan = (
			await db.execute(
				"INSERT INTO rich_life_visions (rich_life_vision_category_id, text, sort_order) VALUES (999, 'Orphan', 5)"
			)
		).lastInsertId;
		await db.execute('PRAGMA foreign_keys = ON');
		await expect(reorderVisions(db, c, [orphan, a1])).rejects.toThrow(VISIONS_NOT_IN_LIST);
		await expect(reorderVisions(db, 999, [orphan])).rejects.toThrow(VISIONS_NOT_IN_LIST);
	});

	it('writes to a vision or category that no longer exists are refused', async () => {
		await expect(renameCategory(db, 999, 'X')).rejects.toThrow(CATEGORY_GONE);
		await expect(removeCategory(db, 999)).rejects.toThrow(CATEGORY_GONE);
		await expect(updateVision(db, 999, 'X')).rejects.toThrow(VISION_GONE);
		await expect(removeVision(db, 999)).rejects.toThrow(VISION_GONE);
		await expect(removeVision(db, 999)).rejects.toBeInstanceOf(VisionRuleError);
	});
});

describe('checkVisionText', () => {
	it('trims, requires and limits', () => {
		expect(checkVisionText('  Japan  ', 'vision')).toEqual({ ok: true, value: 'Japan' });
		expect(checkVisionText('  Travel ', 'category')).toEqual({ ok: true, value: 'Travel' });
		expect(checkVisionText('   ', 'category')).toEqual({ ok: false, message: 'Enter a name for the category.' });
		expect(checkVisionText('', 'vision')).toEqual({ ok: false, message: 'Enter a vision.' });
		expect(checkVisionText('x'.repeat(255), 'vision').ok).toBe(true);
		expect(checkVisionText('x'.repeat(256), 'vision')).toEqual({ ok: false, message: TOO_LONG });
		expect(checkVisionText('x'.repeat(256), 'category')).toEqual({ ok: false, message: TOO_LONG });
	});
});
