import type {
  IAccountPlanRepository,
  IDeviceRepository,
  ITrialSessionRepository,
} from "@invisible-assistant/domain/repositories";
import type { AccountPlan, Device, TrialSession } from "@invisible-assistant/domain/schemas";
import { makeAccountPlan, makeDevice, makeTrialSession } from "@invisible-assistant/domain/testing";

/**
 * In-memory implementations of the account repositories. They follow the same
 * contract as the Drizzle ones (one plan per user, revoked Macs free their seat), so
 * use-case tests exercise behavior rather than call expectations.
 */
export class InMemoryAccountPlanRepository implements IAccountPlanRepository {
  readonly rows = new Map<string, AccountPlan>();

  async findByUserId(userId: string) {
    return this.rows.get(userId) ?? null;
  }

  async create(data: Pick<AccountPlan, "userId" | "kind" | "status">) {
    if (this.rows.has(data.userId)) throw new Error("unique violation: one plan per user");
    const row = makeAccountPlan({ ...data, trialEndsAt: null });
    this.rows.set(data.userId, row);
    return row;
  }

  async update(
    userId: string,
    data: Partial<Pick<AccountPlan, "kind" | "status" | "trialEndsAt">>,
  ) {
    const row = this.rows.get(userId);
    if (!row) return null;
    const next = { ...row, ...data };
    this.rows.set(userId, next);
    return next;
  }
}

export class InMemoryDeviceRepository implements IDeviceRepository {
  readonly rows: Device[] = [];

  seed(overrides: Partial<Device>) {
    const row = makeDevice(overrides);
    this.rows.push(row);
    return row;
  }

  async listActiveByUserId(userId: string) {
    return this.rows
      .filter((d) => d.userId === userId && d.revokedAt === null)
      .sort((a, b) => b.lastCheckAt.getTime() - a.lastCheckAt.getTime());
  }

  async countActiveByUserId(userId: string) {
    return (await this.listActiveByUserId(userId)).length;
  }

  async create(data: Parameters<IDeviceRepository["create"]>[0]) {
    return this.seed({ ...data, createdAt: data.createdAt ?? new Date() });
  }

  async revoke(id: string, userId: string, at: Date) {
    const row = this.rows.find((d) => d.id === id && d.userId === userId && d.revokedAt === null);
    if (!row) return false;
    row.revokedAt = at;
    return true;
  }
}

export class InMemoryTrialSessionRepository implements ITrialSessionRepository {
  readonly rows: TrialSession[] = [];

  seed(overrides: Partial<TrialSession>) {
    const row = makeTrialSession(overrides);
    this.rows.push(row);
    return row;
  }

  async listByUserId(userId: string) {
    return this.rows.filter((session) => session.userId === userId).sort((a, b) => a.slot - b.slot);
  }

  async insertIfFree(data: Parameters<ITrialSessionRepository["insertIfFree"]>[0]) {
    const taken = this.rows.some(
      (session) =>
        session.userId === data.userId &&
        (session.claimId === data.claimId || session.slot === data.slot),
    );
    if (taken) return null;
    return this.seed({ ...data, createdAt: data.createdAt ?? new Date() });
  }
}
