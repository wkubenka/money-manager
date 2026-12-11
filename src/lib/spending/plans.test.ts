import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMigratedDb } from '../testing/migratedDb';
import type { NodeDbDriver } from '../testing/nodeDriver';
import {
	addItem,
	copyPlan,
	createPlan,
	DEFAULT_ITEMS,
	deletePlan,
	getPlan,
	listPlans,
	makeCurrent,
	removeItem,
	reorderItems,
	updateItem,
	updatePlanDetails,
	type PlanDetails
} from './plans';

let db: NodeDbDriver;
let dispose: () => Promise<void>;

beforeEach(async () => {
	({ db, dispose } = await openMigratedDb());
});
afterEach(async () => {
	await dispose();
});

const details = (over: Partial<PlanDetails> = {}): PlanDetails => ({
	name: 'My Plan',
	monthlyIncome: 500000,
	grossMonthlyIncome: 0,
	preTaxInvestments: 0,
	fixedCostsMiscPercent: 15,
	...over
});

describe('spending plan data access', () => {
	it('creates a plan with its details in cents', async () => {
		const id = await createPlan(db, details({ grossMonthlyIncome: 700000, preTaxInvestments: 50000 }), false);
		expect(await getPlan(db, id)).toMatchObject({ name: 'My Plan', monthlyIncome: 500000, grossMonthlyIncome: 700000, preTaxInvestments: 50000, fixedCostsMiscPercent: 15, items: [] });
	});
	it('the first plan becomes current and later ones do not', async () => {
		const a = await createPlan(db, details(), false);
		const b = await createPlan(db, details({ name: 'Second Plan' }), false);
		expect((await getPlan(db, a))!.isCurrent).toBe(true);
		expect((await getPlan(db, b))!.isCurrent).toBe(false);
	});
	it('defaults add the 14 common items at $0 in one running order', async () => {
		const plan = (await getPlan(db, await createPlan(db, details(), true)))!;
		expect(plan.items.map((i) => [i.category, i.name, i.amount, i.sortOrder])).toEqual(
			[
				...DEFAULT_ITEMS.fixed_costs.map((n) => ['fixed_costs', n]),
				...DEFAULT_ITEMS.investments.map((n) => ['investments', n]),
				...DEFAULT_ITEMS.savings.map((n) => ['savings', n])
			].map(([c, n], i) => [c, n, 0, i])
		);
	});
	it('refuses a seventh plan', async () => {
		for (let i = 0; i < 6; i++) await createPlan(db, details(), false);
		await expect(createPlan(db, details({ name: 'One Too Many' }), false)).rejects.toThrow('You can have up to 6 plans.');
		expect(await listPlans(db)).toHaveLength(6);
	});
	it('copies a plan with its items, not as current', async () => {
		const src = await createPlan(db, details({ grossMonthlyIncome: 700000, preTaxInvestments: 50000, fixedCostsMiscPercent: 10 }), false);
		await addItem(db, src, 'fixed_costs', 'Rent', 150000);
		await addItem(db, src, 'investments', '401k', 50000);
		const copy = (await getPlan(db, await copyPlan(db, src)))!;
		expect(copy).toMatchObject({ name: 'Copy of My Plan', monthlyIncome: 500000, grossMonthlyIncome: 700000, preTaxInvestments: 50000, fixedCostsMiscPercent: 10, isCurrent: false });
		expect(copy.items.map((i) => [i.category, i.name, i.amount, i.sortOrder])).toEqual([['fixed_costs', 'Rent', 150000, 0], ['investments', '401k', 50000, 0]]);
	});
	it('two copies started together never exceed six plans', async () => {
		const first = await createPlan(db, details(), false);
		for (let i = 0; i < 4; i++) await createPlan(db, details(), false);
		const results = await Promise.allSettled([copyPlan(db, first), copyPlan(db, first)]);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(await listPlans(db)).toHaveLength(6);
	});
	it("updates a plan's details", async () => {
		const id = await createPlan(db, details(), false);
		await updatePlanDetails(db, id, details({ name: 'Renamed', monthlyIncome: 600000, grossMonthlyIncome: 800000, preTaxInvestments: 1000, fixedCostsMiscPercent: 20 }));
		expect(await getPlan(db, id)).toMatchObject({ name: 'Renamed', monthlyIncome: 600000, grossMonthlyIncome: 800000, preTaxInvestments: 1000, fixedCostsMiscPercent: 20 });
	});
	it('making a plan current unmarks every other, even several', async () => {
		const a = await createPlan(db, details(), false);
		const b = await createPlan(db, details(), false);
		const c = await createPlan(db, details(), false);
		await db.execute('UPDATE spending_plans SET is_current = 1 WHERE id IN (?, ?)', [a, b]);
		await makeCurrent(db, c);
		expect((await listPlans(db)).map((p) => p.isCurrent)).toEqual([false, false, true]);
	});
	it('deleting a plan removes its items', async () => {
		const a = await createPlan(db, details(), true);
		await createPlan(db, details(), false);
		await deletePlan(db, a);
		expect(await db.select('SELECT id FROM spending_plan_items WHERE spending_plan_id = ?', [a])).toEqual([]);
	});
	it('deleting the current plan makes the oldest remaining one current', async () => {
		const a = await createPlan(db, details(), false); // current
		const b = await createPlan(db, details(), false);
		await createPlan(db, details(), false);
		await deletePlan(db, a);
		expect((await listPlans(db)).map((p) => [p.id === b, p.isCurrent])).toEqual([[true, true], [false, false]]);
	});
	it('deleting a plan that is not current leaves the current one alone', async () => {
		const a = await createPlan(db, details(), false);
		const b = await createPlan(db, details(), false);
		const c = await createPlan(db, details(), false);
		await makeCurrent(db, c);
		await deletePlan(db, a);
		expect((await listPlans(db)).map((p) => [p.id, p.isCurrent])).toEqual([[b, false], [c, true]]);
	});
	it('refuses to delete the only plan', async () => {
		const a = await createPlan(db, details(), false);
		await expect(deletePlan(db, a)).rejects.toThrow("You can't delete your only plan.");
	});
	it('new items go last in their own category', async () => {
		const p = await createPlan(db, details(), false);
		await addItem(db, p, 'fixed_costs', 'Rent', 150000);
		await addItem(db, p, 'fixed_costs', 'Utilities', 20000);
		await addItem(db, p, 'investments', '401k', 50000);
		expect((await getPlan(db, p))!.items.map((i) => [i.name, i.sortOrder])).toEqual([['Rent', 0], ['401k', 0], ['Utilities', 1]]);
	});
	it('refuses a 16th item in a category and any guilt-free item', async () => {
		const p = await createPlan(db, details(), false);
		for (let i = 0; i < 15; i++) await addItem(db, p, 'fixed_costs', `Item ${i}`, 100);
		await expect(addItem(db, p, 'fixed_costs', 'One Too Many', 10000)).rejects.toThrow('A category can have up to 15 items.');
		await expect(addItem(db, p, 'guilt_free', 'Fun', 100)).rejects.toThrow("Guilt-Free is calculated from what's left and can't have items.");
	});
	it('updates and removes an item, leaving gaps in the order', async () => {
		const p = await createPlan(db, details(), false);
		for (const n of ['A', 'B', 'C']) await addItem(db, p, 'savings', n, 100);
		let items = (await getPlan(db, p))!.items;
		await updateItem(db, items[0].id, 'Renamed', 4200);
		await removeItem(db, items[1].id);
		items = (await getPlan(db, p))!.items;
		expect(items.map((i) => [i.name, i.amount, i.sortOrder])).toEqual([['Renamed', 4200, 0], ['C', 100, 2]]);
	});
	it('reorders a category, numbering it from zero', async () => {
		const p = await createPlan(db, details(), false);
		for (const n of ['Rent', 'Utilities', 'Insurance']) await addItem(db, p, 'fixed_costs', n, 100);
		const [rent, utilities, insurance] = (await getPlan(db, p))!.items;
		await reorderItems(db, p, 'fixed_costs', [insurance.id, rent.id, utilities.id]);
		expect((await getPlan(db, p))!.items.map((i) => [i.name, i.sortOrder])).toEqual([['Insurance', 0], ['Rent', 1], ['Utilities', 2]]);
	});
	it('refuses a reorder with an item from elsewhere and changes nothing', async () => {
		const p = await createPlan(db, details(), false);
		for (const n of ['Rent', 'Utilities']) await addItem(db, p, 'fixed_costs', n, 100);
		await addItem(db, p, 'investments', '401k', 100);
		const [rent, invest, utilities] = (await getPlan(db, p))!.items;
		await expect(reorderItems(db, p, 'fixed_costs', [utilities.id, rent.id, invest.id])).rejects.toThrow("Those items aren't all in this plan's Fixed Costs.");
		expect((await getPlan(db, p))!.items.map((i) => [i.name, i.sortOrder])).toEqual([['Rent', 0], ['401k', 0], ['Utilities', 1]]);
	});
	it('writes to a plan or item that no longer exists are refused', async () => {
		await expect(updatePlanDetails(db, 999, details())).rejects.toThrow("This plan isn't in this file any more.");
		await expect(copyPlan(db, 999)).rejects.toThrow("This plan isn't in this file any more.");
		await expect(addItem(db, 999, 'savings', 'X', 100)).rejects.toThrow("This plan isn't in this file any more.");
		await expect(updateItem(db, 999, 'X', 100)).rejects.toThrow("This item isn't in the plan any more.");
		await expect(removeItem(db, 999)).rejects.toThrow("This item isn't in the plan any more.");
		expect(await getPlan(db, 999)).toBeNull();
	});
});
