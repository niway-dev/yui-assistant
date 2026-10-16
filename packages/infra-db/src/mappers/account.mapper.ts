import type { AccountPlan, Device } from "@invisible-assistant/domain/schemas";
import type { accountPlanTable, deviceTable } from "../schema/account";

type AccountPlanRow = typeof accountPlanTable.$inferSelect;
type DeviceRow = typeof deviceTable.$inferSelect;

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
