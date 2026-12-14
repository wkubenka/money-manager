import type { Db, SqlValue } from '../db/types';
import { TOO_LONG } from '../forms/fields';

export interface Vision {
	id: number;
	categoryId: number | null;
	text: string;
	sortOrder: number;
}

export interface VisionCategory {
	id: number;
	name: string;
	sortOrder: number;
	visions: Vision[];
}

export interface VisionBoard {
	categories: VisionCategory[];
	uncategorized: Vision[];
}

export class VisionRuleError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'VisionRuleError';
	}
}

const VISION_GONE = "This vision isn't in this file any more.";
const CATEGORY_GONE = "This category isn't in this file any more.";
const VISIONS_NOT_IN_LIST = "Those visions aren't all in this list.";
const CATEGORIES_NOT_ON_BOARD = "Those categories aren't all on the board.";

interface CategoryRow {
	id: number;
	name: string;
	sort_order: number;
}

interface VisionRow {
	id: number;
	rich_life_vision_category_id: number | null;
	text: string;
	sort_order: number;
}

function toVision(row: VisionRow): Vision {
	return {
		id: row.id,
		categoryId: row.rich_life_vision_category_id,
		text: row.text,
		sortOrder: row.sort_order
	};
}

export async function loadVisionBoard(db: Db): Promise<VisionBoard> {
	const categoryRows = await db.select<CategoryRow>(
		'SELECT id, name, sort_order FROM rich_life_vision_categories ORDER BY sort_order, id'
	);
	const visionRows = await db.select<VisionRow>(
		'SELECT id, rich_life_vision_category_id, text, sort_order FROM rich_life_visions ORDER BY sort_order, id'
	);
	const categories = new Map<number, VisionCategory>();
	for (const row of categoryRows) {
		categories.set(row.id, { id: row.id, name: row.name, sortOrder: row.sort_order, visions: [] });
	}
	const uncategorized: Vision[] = [];
	for (const row of visionRows) {
		const vision = toVision(row);
		const category = vision.categoryId === null ? undefined : categories.get(vision.categoryId);
		(category ? category.visions : uncategorized).push(vision);
	}
	return { categories: [...categories.values()], uncategorized };
}

export function checkVisionText(
	text: string,
	kind: 'category' | 'vision'
): { ok: true; value: string } | { ok: false; message: string } {
	const value = text.trim();
	if (value === '') {
		return { ok: false, message: kind === 'category' ? 'Enter a name for the category.' : 'Enter a vision.' };
	}
	if ([...value].length > 255) return { ok: false, message: TOO_LONG };
	return { ok: true, value };
}

export async function addCategory(db: Db, name: string): Promise<number> {
	const result = await db.execute(
		`INSERT INTO rich_life_vision_categories (name, sort_order)
		SELECT ?, COALESCE(MAX(sort_order), 0) + 1 FROM rich_life_vision_categories`,
		[name]
	);
	return result.lastInsertId;
}

export async function renameCategory(db: Db, id: number, name: string): Promise<void> {
	const result = await db.execute(
		'UPDATE rich_life_vision_categories SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
		[name, id]
	);
	if (result.rowsAffected === 0) throw new VisionRuleError(CATEGORY_GONE);
}

/** Its visions become uncategorized (ON DELETE SET NULL). */
export async function removeCategory(db: Db, id: number): Promise<void> {
	const result = await db.execute('DELETE FROM rich_life_vision_categories WHERE id = ?', [id]);
	if (result.rowsAffected === 0) throw new VisionRuleError(CATEGORY_GONE);
}

async function checkedReorder(
	db: Db,
	table: string,
	ids: number[],
	orderedIds: number[],
	message: string
): Promise<void> {
	const owned = new Set(ids);
	if (new Set(orderedIds).size !== orderedIds.length || !orderedIds.every((id) => owned.has(id))) {
		throw new VisionRuleError(message);
	}
	if (orderedIds.length === 0) return;
	await db.transaction(
		orderedIds.map((id, index) => ({
			sql: `UPDATE ${table} SET sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
			params: [index, id]
		}))
	);
}

export async function reorderCategories(db: Db, orderedIds: number[]): Promise<void> {
	const rows = await db.select<{ id: number }>('SELECT id FROM rich_life_vision_categories');
	await checkedReorder(
		db,
		'rich_life_vision_categories',
		rows.map((r) => r.id),
		orderedIds,
		CATEGORIES_NOT_ON_BOARD
	);
}

/**
 * The visions in one list, as a WHERE clause. A null categoryId is the uncategorized list, which also holds a vision
 * whose category is missing (only possible in a file written with foreign keys off), as `loadVisionBoard` shows it.
 */
function inList(categoryId: number | null): { where: string; params: SqlValue[] } {
	return categoryId === null
		? {
				where:
					'(rich_life_vision_category_id IS NULL OR rich_life_vision_category_id NOT IN (SELECT id FROM rich_life_vision_categories))',
				params: []
			}
		: {
				where: 'rich_life_vision_category_id IN (SELECT id FROM rich_life_vision_categories WHERE id = ?)',
				params: [categoryId]
			};
}

/** A null categoryId is the uncategorized list. */
export async function addVision(db: Db, categoryId: number | null, text: string): Promise<number> {
	const list = inList(categoryId);
	const result = await db.execute(
		`INSERT INTO rich_life_visions (rich_life_vision_category_id, text, sort_order)
		SELECT ?, ?,
			(SELECT COALESCE(MAX(sort_order), 0) + 1 FROM rich_life_visions WHERE ${list.where})
		WHERE ? IS NULL OR EXISTS (SELECT 1 FROM rich_life_vision_categories WHERE id = ?)`,
		[categoryId, text, ...list.params, categoryId, categoryId]
	);
	if (result.rowsAffected === 0) throw new VisionRuleError(CATEGORY_GONE);
	return result.lastInsertId;
}

export async function updateVision(db: Db, id: number, text: string): Promise<void> {
	const result = await db.execute(
		'UPDATE rich_life_visions SET text = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
		[text, id]
	);
	if (result.rowsAffected === 0) throw new VisionRuleError(VISION_GONE);
}

export async function removeVision(db: Db, id: number): Promise<void> {
	const result = await db.execute('DELETE FROM rich_life_visions WHERE id = ?', [id]);
	if (result.rowsAffected === 0) throw new VisionRuleError(VISION_GONE);
}

export async function reorderVisions(db: Db, categoryId: number | null, orderedIds: number[]): Promise<void> {
	const list = inList(categoryId);
	const rows = await db.select<{ id: number }>(`SELECT id FROM rich_life_visions WHERE ${list.where}`, list.params);
	await checkedReorder(
		db,
		'rich_life_visions',
		rows.map((r) => r.id),
		orderedIds,
		VISIONS_NOT_IN_LIST
	);
}
