import type { Db, SqlValue, Statement } from '../db/types';
import { ENSURE_CURRENT_PLAN } from '../document/invariants';
import { CATEGORY, PLANNED_CATEGORIES, type SpendingCategory } from './category';

export const MAX_PLANS = 6;
export const MAX_ITEMS_PER_CATEGORY = 15;

export const DEFAULT_ITEMS: Record<'fixed_costs' | 'investments' | 'savings', string[]> = {
	fixed_costs: [
		'Rent / Mortgage',
		'Utilities (gas, water, electric, internet, cable, etc.)',
		'Insurance (medical, auto, home / renters, etc.)',
		'Car Payment / Transportation',
		'Debt Payments',
		'Groceries',
		'Clothes',
		'Phone',
		'Subscriptions (Netflix, gym membership, meal services, Amazon, etc.)'
	],
	investments: ['Post-Tax Retirement Savings', 'Stocks'],
	savings: ['Emergency Fund', 'Vacations', 'Gifts']
};

export interface PlanItem {
	id: number;
	category: SpendingCategory;
	name: string;
	amount: number;
	sortOrder: number;
}

export interface PlanDetails {
	name: string;
	monthlyIncome: number;
	grossMonthlyIncome: number;
	preTaxInvestments: number;
	fixedCostsMiscPercent: number;
}

export interface Plan extends PlanDetails {
	id: number;
	isCurrent: boolean;
	items: PlanItem[];
}

export class PlanRuleError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'PlanRuleError';
	}
}

const PLAN_GONE = "This plan isn't in this file any more.";
const ITEM_GONE = "This item isn't in the plan any more.";

// Limit checks read then write, so limit-checked writes run one at a time.
let chain: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
	const run = chain.then(fn);
	chain = run.then(
		() => undefined,
		() => undefined
	);
	return run;
}

interface PlanRow {
	id: number;
	name: string;
	monthly_income: number;
	gross_monthly_income: number;
	pre_tax_investments: number;
	is_current: number;
	fixed_costs_misc_percent: number;
}

interface ItemRow {
	id: number;
	spending_plan_id: number;
	category: SpendingCategory;
	name: string;
	amount: number;
	sort_order: number;
}

const PLAN_COLUMNS =
	'id, name, monthly_income, gross_monthly_income, pre_tax_investments, is_current, fixed_costs_misc_percent';

function toPlan(row: PlanRow, items: PlanItem[]): Plan {
	return {
		id: row.id,
		name: row.name,
		monthlyIncome: row.monthly_income,
		grossMonthlyIncome: row.gross_monthly_income,
		preTaxInvestments: row.pre_tax_investments,
		fixedCostsMiscPercent: row.fixed_costs_misc_percent,
		isCurrent: row.is_current === 1,
		items
	};
}

function toItem(row: ItemRow): PlanItem {
	return { id: row.id, category: row.category, name: row.name, amount: row.amount, sortOrder: row.sort_order };
}

export async function listPlans(db: Db): Promise<Plan[]> {
	const plans = await db.select<PlanRow>(`SELECT ${PLAN_COLUMNS} FROM spending_plans ORDER BY id`);
	const items = await db.select<ItemRow>(
		'SELECT id, spending_plan_id, category, name, amount, sort_order FROM spending_plan_items ORDER BY sort_order, id'
	);
	const byPlan = new Map<number, PlanItem[]>();
	for (const row of items) {
		const list = byPlan.get(row.spending_plan_id) ?? [];
		list.push(toItem(row));
		byPlan.set(row.spending_plan_id, list);
	}
	return plans.map((row) => toPlan(row, byPlan.get(row.id) ?? []));
}

export async function getPlan(db: Db, id: number): Promise<Plan | null> {
	const rows = await db.select<PlanRow>(`SELECT ${PLAN_COLUMNS} FROM spending_plans WHERE id = ?`, [id]);
	if (rows.length === 0) return null;
	const items = await db.select<ItemRow>(
		'SELECT id, spending_plan_id, category, name, amount, sort_order FROM spending_plan_items WHERE spending_plan_id = ? ORDER BY sort_order, id',
		[id]
	);
	return toPlan(rows[0], items.map(toItem));
}

async function count(db: Db, sql: string, params: SqlValue[] = []): Promise<number> {
	const rows = await db.select<{ n: number }>(sql, params);
	return rows[0].n;
}

async function assertPlanExists(db: Db, id: number): Promise<void> {
	if ((await count(db, 'SELECT COUNT(*) AS n FROM spending_plans WHERE id = ?', [id])) === 0) {
		throw new PlanRuleError(PLAN_GONE);
	}
}

async function assertRoomForPlan(db: Db): Promise<void> {
	if ((await count(db, 'SELECT COUNT(*) AS n FROM spending_plans')) >= MAX_PLANS) {
		throw new PlanRuleError(`You can have up to ${MAX_PLANS} plans.`);
	}
}

const NEW_PLAN_ITEMS_TARGET = '(SELECT MAX(id) FROM spending_plans)';

export function createPlan(db: Db, details: PlanDetails, includeDefaults: boolean): Promise<number> {
	return exclusive(async () => {
		await assertRoomForPlan(db);
		const statements: Statement[] = [
			{
				sql: `INSERT INTO spending_plans
					(name, monthly_income, gross_monthly_income, pre_tax_investments, fixed_costs_misc_percent, is_current)
					VALUES (?, ?, ?, ?, ?, NOT EXISTS (SELECT 1 FROM spending_plans))`,
				params: [
					details.name,
					details.monthlyIncome,
					details.grossMonthlyIncome,
					details.preTaxInvestments,
					details.fixedCostsMiscPercent
				]
			}
		];
		if (includeDefaults) {
			let sortOrder = 0;
			for (const category of PLANNED_CATEGORIES) {
				for (const name of DEFAULT_ITEMS[category]) {
					statements.push({
						sql: `INSERT INTO spending_plan_items (spending_plan_id, category, name, amount, sort_order)
							VALUES (${NEW_PLAN_ITEMS_TARGET}, ?, ?, 0, ?)`,
						params: [category, name, sortOrder++]
					});
				}
			}
		}
		const results = await db.transaction(statements);
		return results[0].lastInsertId;
	});
}

export async function updatePlanDetails(db: Db, id: number, details: PlanDetails): Promise<void> {
	const result = await db.execute(
		`UPDATE spending_plans SET name = ?, monthly_income = ?, gross_monthly_income = ?, pre_tax_investments = ?,
			fixed_costs_misc_percent = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
		[
			details.name,
			details.monthlyIncome,
			details.grossMonthlyIncome,
			details.preTaxInvestments,
			details.fixedCostsMiscPercent,
			id
		]
	);
	if (result.rowsAffected === 0) throw new PlanRuleError(PLAN_GONE);
}

export function copyPlan(db: Db, id: number): Promise<number> {
	return exclusive(async () => {
		await assertPlanExists(db, id);
		await assertRoomForPlan(db);
		const results = await db.transaction([
			{
				sql: `INSERT INTO spending_plans
					(name, monthly_income, gross_monthly_income, pre_tax_investments, is_current, fixed_costs_misc_percent)
					SELECT 'Copy of ' || name, monthly_income, gross_monthly_income, pre_tax_investments, 0, fixed_costs_misc_percent
					FROM spending_plans WHERE id = ?`,
				params: [id]
			},
			{
				sql: `INSERT INTO spending_plan_items (spending_plan_id, category, name, amount, sort_order)
					SELECT ${NEW_PLAN_ITEMS_TARGET}, category, name, amount, sort_order
					FROM spending_plan_items WHERE spending_plan_id = ? ORDER BY sort_order, id`,
				params: [id]
			}
		]);
		return results[0].lastInsertId;
	});
}

export async function makeCurrent(db: Db, id: number): Promise<void> {
	await assertPlanExists(db, id);
	await db.transaction([
		{
			sql: 'UPDATE spending_plans SET is_current = 0, updated_at = CURRENT_TIMESTAMP WHERE is_current != 0 AND id != ?',
			params: [id]
		},
		{ sql: 'UPDATE spending_plans SET is_current = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?', params: [id] },
		ENSURE_CURRENT_PLAN
	]);
}

export async function deletePlan(db: Db, id: number): Promise<void> {
	await assertPlanExists(db, id);
	if ((await count(db, 'SELECT COUNT(*) AS n FROM spending_plans')) <= 1) {
		throw new PlanRuleError("You can't delete your only plan.");
	}
	await db.transaction([{ sql: 'DELETE FROM spending_plans WHERE id = ?', params: [id] }, ENSURE_CURRENT_PLAN]);
}

export function addItem(
	db: Db,
	planId: number,
	category: SpendingCategory,
	name: string,
	amount: number
): Promise<void> {
	return exclusive(async () => {
		if (!(PLANNED_CATEGORIES as readonly string[]).includes(category)) {
			throw new PlanRuleError("Guilt-Free is calculated from what's left and can't have items.");
		}
		await assertPlanExists(db, planId);
		const existing = await count(
			db,
			'SELECT COUNT(*) AS n FROM spending_plan_items WHERE spending_plan_id = ? AND category = ?',
			[planId, category]
		);
		if (existing >= MAX_ITEMS_PER_CATEGORY) {
			throw new PlanRuleError(`A category can have up to ${MAX_ITEMS_PER_CATEGORY} items.`);
		}
		await db.transaction([
			{
				sql: `INSERT INTO spending_plan_items (spending_plan_id, category, name, amount, sort_order)
					VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM spending_plan_items
						WHERE spending_plan_id = ? AND category = ?))`,
				params: [planId, category, name, amount, planId, category]
			}
		]);
	});
}

export async function updateItem(db: Db, itemId: number, name: string, amount: number): Promise<void> {
	const result = await db.execute(
		'UPDATE spending_plan_items SET name = ?, amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
		[name, amount, itemId]
	);
	if (result.rowsAffected === 0) throw new PlanRuleError(ITEM_GONE);
}

export async function removeItem(db: Db, itemId: number): Promise<void> {
	const result = await db.execute('DELETE FROM spending_plan_items WHERE id = ?', [itemId]);
	if (result.rowsAffected === 0) throw new PlanRuleError(ITEM_GONE);
}

export async function reorderItems(
	db: Db,
	planId: number,
	category: SpendingCategory,
	orderedIds: number[]
): Promise<void> {
	const rows = await db.select<{ id: number }>(
		'SELECT id FROM spending_plan_items WHERE spending_plan_id = ? AND category = ?',
		[planId, category]
	);
	const owned = new Set(rows.map((r) => r.id));
	if (new Set(orderedIds).size !== orderedIds.length || !orderedIds.every((id) => owned.has(id))) {
		throw new PlanRuleError(`Those items aren't all in this plan's ${CATEGORY[category].label}.`);
	}
	if (orderedIds.length === 0) return;
	await db.transaction(
		orderedIds.map((id, index) => ({
			sql: 'UPDATE spending_plan_items SET sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
			params: [index, id]
		}))
	);
}
