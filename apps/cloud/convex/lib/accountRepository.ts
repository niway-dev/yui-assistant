/** `IAccountPlanRepository` for an action, over `accountPlans.ts` (one transaction per call). */
import type { PlanKind, PlanStatus } from "@invisible-assistant/domain/constants";
import type { IAccountPlanRepository } from "@invisible-assistant/domain/repositories";
import type { AccountPlan } from "@invisible-assistant/domain/schemas";

import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import type { PlanRecord } from "../accountPlans";

export type RunCtx = Pick<ActionCtx, "runQuery" | "runMutation">;

function toAccountPlan(record: PlanRecord): AccountPlan {
  return {
    id: record.id,
    userId: record.userId,
    kind: record.kind,
    status: record.status,
    trialEndsAt: record.trialEndsAt === null ? null : new Date(record.trialEndsAt),
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  };
}

export class ConvexAccountPlanRepository implements IAccountPlanRepository {
  constructor(private ctx: RunCtx) {}

  async findByUserId(userId: string): Promise<AccountPlan | null> {
    const record = await this.ctx.runQuery(internal.accountPlans.findByUserId, { userId });
    return record ? toAccountPlan(record) : null;
  }

  async create(data: { userId: string; kind: PlanKind; status: PlanStatus }): Promise<AccountPlan> {
    const record = await this.ctx.runMutation(internal.accountPlans.create, data);
    return toAccountPlan(record);
  }

  async update(
    userId: string,
    data: Partial<Pick<AccountPlan, "kind" | "status" | "trialEndsAt">>,
  ): Promise<AccountPlan | null> {
    const record = await this.ctx.runMutation(internal.accountPlans.update, {
      userId,
      ...(data.kind === undefined ? {} : { kind: data.kind }),
      ...(data.status === undefined ? {} : { status: data.status }),
      ...(data.trialEndsAt === undefined
        ? {}
        : { trialEndsAt: data.trialEndsAt === null ? null : data.trialEndsAt.getTime() }),
    });
    return record ? toAccountPlan(record) : null;
  }
}
