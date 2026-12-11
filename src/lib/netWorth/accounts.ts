import type { Db } from '../db/types';
import { toScale } from '../format/phpMath';
import type { AccountCategory } from './accountCategory';

export interface Account {
	id: number;
	category: AccountCategory;
	name: string;
	balance: number;
	sortOrder: number;
	isEmergencyFund: boolean;
	minimumPayment: number | null;
	interestRate: number | null;
}

export interface NewAccount {
	category: AccountCategory;
	name: string;
	balance: number;
	minimumPayment: number | null;
	interestRate: number | null;
}

/** Undefined fields keep the stored value; null clears a debt field. */
export interface AccountChange {
	name?: string;
	balance: number;
	minimumPayment?: number | null;
	interestRate?: number | null;
}

export class AccountRuleError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'AccountRuleError';
	}
}

const ACCOUNT_GONE = "This account isn't in this file any more.";
const EMERGENCY_FUND_KEPT = "The emergency fund can't be removed.";

export interface AccountRow {
	id: number;
	category: AccountCategory;
	name: string;
	balance: number;
	sort_order: number;
	is_emergency_fund: number;
	minimum_payment: number | null;
	interest_rate: number | null;
}

/** The shared row mapper. The rate reads back at two decimals, like the old app's `decimal:2` cast. */
export function toAccount(row: AccountRow): Account {
	return {
		id: row.id,
		category: row.category,
		name: row.name,
		balance: row.balance,
		sortOrder: row.sort_order,
		isEmergencyFund: row.is_emergency_fund === 1,
		minimumPayment: row.minimum_payment,
		interestRate: row.interest_rate === null ? null : Number(toScale(row.interest_rate, 2))
	};
}

export async function listAccounts(db: Db): Promise<Account[]> {
	const rows = await db.select<AccountRow>(
		`SELECT id, category, name, balance, sort_order, is_emergency_fund, minimum_payment, interest_rate
		FROM net_worth_accounts ORDER BY sort_order, name, id`
	);
	return rows.map(toAccount);
}

export async function addAccount(db: Db, a: NewAccount): Promise<number> {
	const isDebt = a.category === 'debt';
	const result = await db.execute(
		`INSERT INTO net_worth_accounts (category, name, balance, sort_order, minimum_payment, interest_rate)
		VALUES (?, ?, ?, 0, ?, ?)`,
		[a.category, a.name, a.balance, isDebt ? a.minimumPayment : null, isDebt ? a.interestRate : null]
	);
	return result.lastInsertId;
}

export async function updateAccount(db: Db, id: number, change: AccountChange): Promise<void> {
	const result = await db.execute(
		`UPDATE net_worth_accounts SET
			name = CASE WHEN is_emergency_fund = 1 THEN name ELSE COALESCE(?, name) END,
			balance = ?,
			minimum_payment = CASE WHEN category = 'debt' AND ? THEN ? ELSE minimum_payment END,
			interest_rate = CASE WHEN category = 'debt' AND ? THEN ? ELSE interest_rate END,
			updated_at = CURRENT_TIMESTAMP
		WHERE id = ?`,
		[
			change.name ?? null,
			change.balance,
			change.minimumPayment === undefined ? 0 : 1,
			change.minimumPayment ?? null,
			change.interestRate === undefined ? 0 : 1,
			change.interestRate ?? null,
			id
		]
	);
	if (result.rowsAffected === 0) throw new AccountRuleError(ACCOUNT_GONE);
}

export async function removeAccount(db: Db, id: number): Promise<void> {
	const result = await db.execute('DELETE FROM net_worth_accounts WHERE id = ? AND is_emergency_fund = 0', [id]);
	if (result.rowsAffected > 0) return;
	const rows = await db.select<{ id: number }>('SELECT id FROM net_worth_accounts WHERE id = ?', [id]);
	throw new AccountRuleError(rows.length === 0 ? ACCOUNT_GONE : EMERGENCY_FUND_KEPT);
}
