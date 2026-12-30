import type { AccountPlan, Device, TrialSession } from "@invisible-assistant/domain/schemas";
import type { accountPlanTable, deviceTable, trialSessionTable } from "../schema/account";

type AccountPlanRow = typeof accountPlanTable.$inferSelect;
type DeviceRow = typeof deviceTable.$inferSelect;
type TrialSessionRow = typeof trialSessionTable.$inferSelect;

export function mapAccountPlanToDomain(row: AccountPlanRow): AccountPlan {
  return {
    id: row.id,
    userId: row.userId,
    kind: row.kind,
    status: row.status,
    trialEndsAt: row.trialEndsAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapDeviceToDomain(row: DeviceRow): Device {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    osVersion: row.osVersion,
    appVersion: row.appVersion,
    lastCheckAt: row.lastCheckAt,
    revokedAt: row.revokedAt ?? null,
    createdAt: row.createdAt,
  };
}

export function mapTrialSessionToDomain(row: TrialSessionRow): TrialSession {
  return {
    id: row.id,
    userId: row.userId,
    claimId: row.claimId,
    slot: row.slot,
    createdAt: row.createdAt,
  };
}
