import type { Db } from '../db/types';

/** An emergency fund account always exists. */
async function ensureEmergencyFund(db: Db): Promise<void> {
  await db.execute(
    `INSERT INTO net_worth_accounts (category, name, balance, sort_order, is_emergency_fund)
     SELECT 'savings', 'Emergency Fund', 0, 0, 1
     WHERE NOT EXISTS (SELECT 1 FROM net_worth_accounts WHERE is_emergency_fund = 1)`
  );
}

/** When any plan exists, exactly one is current (the lowest id if none is). */
async function ensureCurrentPlan(db: Db): Promise<void> {
  await db.execute(
    `UPDATE spending_plans SET is_current = 1
     WHERE id = (SELECT MIN(id) FROM spending_plans)
       AND NOT EXISTS (SELECT 1 FROM spending_plans WHERE is_current = 1)`
  );
}

export async function applyInvariants(db: Db): Promise<void> {
  await ensureEmergencyFund(db);
  await ensureCurrentPlan(db);
}
