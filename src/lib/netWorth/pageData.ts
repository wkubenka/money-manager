import type { Db } from '../db/types';
import { getProfile, type Profile } from '../profile/profile';
import { listPlans, type Plan } from '../spending/plans';
import { listAccounts, type Account } from './accounts';

export interface NetWorthPageData {
	accounts: Account[];
	profile: Profile;
	/** The lowest-id plan marked current, with its items; null when none is. */
	currentPlan: Plan | null;
}

export async function loadNetWorthPage(db: Db): Promise<NetWorthPageData> {
	const accounts = await listAccounts(db);
	const profile = await getProfile(db);
	const plans = await listPlans(db);
	return { accounts, profile, currentPlan: plans.find((p) => p.isCurrent) ?? null };
}
