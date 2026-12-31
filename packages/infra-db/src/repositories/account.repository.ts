import { and, asc, count, desc, eq, isNull } from "drizzle-orm";
import type { PlanKind, PlanStatus } from "@invisible-assistant/domain/constants";
import type {
  IAccountPlanRepository,
  IDeviceRepository,
  ITrialSessionRepository,
} from "@invisible-assistant/domain/repositories";
import type {
  AccountPlan,
  CreateDevice,
  CreateTrialSession,
  Device,
  TrialSession,
} from "@invisible-assistant/domain/schemas";
import type { DatabaseClient } from "../client";
import {
  mapAccountPlanToDomain,
  mapDeviceToDomain,
  mapTrialSessionToDomain,
} from "../mappers/account.mapper";
import { accountPlanTable, deviceTable, trialSessionTable } from "../schema";

export class AccountPlanRepository implements IAccountPlanRepository {
  constructor(private db: DatabaseClient) {}

  async findByUserId(userId: string): Promise<AccountPlan | null> {
    const rows = await this.db
      .select()
      .from(accountPlanTable)
      .where(eq(accountPlanTable.userId, userId))
      .limit(1);
    return rows[0] ? mapAccountPlanToDomain(rows[0]) : null;
  }

  async create(data: { userId: string; kind: PlanKind; status: PlanStatus }): Promise<AccountPlan> {
    const rows = await this.db.insert(accountPlanTable).values(data).returning();
    return mapAccountPlanToDomain(rows[0]!);
  }

  async update(
    userId: string,
    data: Partial<Pick<AccountPlan, "kind" | "status" | "trialEndsAt">>,
  ): Promise<AccountPlan | null> {
    const rows = await this.db
      .update(accountPlanTable)
      .set(data)
      .where(eq(accountPlanTable.userId, userId))
      .returning();
    return rows[0] ? mapAccountPlanToDomain(rows[0]) : null;
  }
}

export class DeviceRepository implements IDeviceRepository {
  constructor(private db: DatabaseClient) {}

  async listActiveByUserId(userId: string): Promise<Device[]> {
    const rows = await this.db
      .select()
      .from(deviceTable)
      .where(and(eq(deviceTable.userId, userId), isNull(deviceTable.revokedAt)))
      .orderBy(desc(deviceTable.lastCheckAt));
    return rows.map(mapDeviceToDomain);
  }

  async countActiveByUserId(userId: string): Promise<number> {
    const rows = await this.db
      .select({ count: count() })
      .from(deviceTable)
      .where(and(eq(deviceTable.userId, userId), isNull(deviceTable.revokedAt)));
    return rows[0]?.count ?? 0;
  }

  async create(data: CreateDevice): Promise<Device> {
    const rows = await this.db.insert(deviceTable).values(data).returning();
    return mapDeviceToDomain(rows[0]!);
  }

  async revoke(id: string, userId: string, at: Date): Promise<boolean> {
    const rows = await this.db
      .update(deviceTable)
      .set({ revokedAt: at })
      .where(
        and(eq(deviceTable.id, id), eq(deviceTable.userId, userId), isNull(deviceTable.revokedAt)),
      )
      .returning({ id: deviceTable.id });
    return rows.length > 0;
  }
}

export class TrialSessionRepository implements ITrialSessionRepository {
  constructor(private db: DatabaseClient) {}

  async listByUserId(userId: string): Promise<TrialSession[]> {
    const rows = await this.db
      .select()
      .from(trialSessionTable)
      .where(eq(trialSessionTable.userId, userId))
      .orderBy(asc(trialSessionTable.slot));
    return rows.map(mapTrialSessionToDomain);
  }

  async insertIfFree(data: CreateTrialSession): Promise<TrialSession | null> {
    const rows = await this.db
      .insert(trialSessionTable)
      .values(data)
      .onConflictDoNothing()
      .returning();
    return rows[0] ? mapTrialSessionToDomain(rows[0]) : null;
  }
}
