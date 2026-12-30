/** `ITrialSessionRepository` for an action, over `trialSessions.ts`. */
import type { ITrialSessionRepository } from "@invisible-assistant/domain/repositories";
import type { CreateTrialSession, TrialSession } from "@invisible-assistant/domain/schemas";

import { internal } from "../_generated/api";
import type { TrialSessionRecord } from "../trialSessions";
import type { RunCtx } from "./accountRepository";

function toTrialSession(record: TrialSessionRecord): TrialSession {
  return { ...record, createdAt: new Date(record.createdAt) };
}

export class ConvexTrialSessionRepository implements ITrialSessionRepository {
  constructor(private ctx: RunCtx) {}

  async listByUserId(userId: string): Promise<TrialSession[]> {
    const records = await this.ctx.runQuery(internal.trialSessions.listByUserId, { userId });
    return records.map(toTrialSession);
  }

  async insertIfFree(data: CreateTrialSession): Promise<TrialSession | null> {
    const record = await this.ctx.runMutation(internal.trialSessions.insertIfFree, {
      userId: data.userId,
      claimId: data.claimId,
      slot: data.slot,
      createdAt: data.createdAt?.getTime() ?? Date.now(),
    });
    return record ? toTrialSession(record) : null;
  }
}
