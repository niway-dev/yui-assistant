import type { Infer } from "convex/values";
import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";

const kindValidator = v.union(v.literal("license"), v.literal("cloud"));
const statusValidator = v.union(v.literal("trial"), v.literal("active"), v.literal("canceled"));

export const planRecord = v.object({
  id: v.string(),
  userId: v.string(),
  kind: kindValidator,
  status: statusValidator,
  trialEndsAt: v.union(v.number(), v.null()),
  createdAt: v.number(),
  updatedAt: v.number(),
});

export type PlanRecord = Infer<typeof planRecord>;

function toRecord(doc: Doc<"accountPlans">): PlanRecord {
  return {
    id: doc._id as string,
    userId: doc.userId,
    kind: doc.kind,
    status: doc.status,
    trialEndsAt: doc.trialEndsAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export const findByUserId = internalQuery({
  args: { userId: v.string() },
  returns: v.union(planRecord, v.null()),
  handler: async (ctx, { userId }) => {
    const row = await ctx.db
      .query("accountPlans")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    return row ? toRecord(row) : null;
  },
});

export const create = internalMutation({
  args: {
    userId: v.string(),
    kind: kindValidator,
    status: statusValidator,
  },
  returns: planRecord,
  handler: async (ctx, { userId, kind, status }) => {
    const existing = await ctx.db
      .query("accountPlans")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (existing) throw new Error("account plan already exists for user");
    const now = Date.now();
    const id = await ctx.db.insert("accountPlans", {
      userId,
      kind,
      status,
      trialEndsAt: null,
      createdAt: now,
      updatedAt: now,
    });
    return {
      id: id as string,
      userId,
      kind,
      status,
      trialEndsAt: null,
      createdAt: now,
      updatedAt: now,
    };
  },
});

export const update = internalMutation({
  args: {
    userId: v.string(),
    kind: v.optional(kindValidator),
    status: v.optional(statusValidator),
    trialEndsAt: v.optional(v.union(v.number(), v.null())),
  },
  returns: v.union(planRecord, v.null()),
  handler: async (ctx, { userId, kind, status, trialEndsAt }) => {
    const existing = await ctx.db
      .query("accountPlans")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (!existing) return null;
    const patch: {
      kind?: PlanRecord["kind"];
      status?: PlanRecord["status"];
      trialEndsAt?: number | null;
      updatedAt: number;
    } = { updatedAt: Date.now() };
    if (kind !== undefined) patch.kind = kind;
    if (status !== undefined) patch.status = status;
    if (trialEndsAt !== undefined) patch.trialEndsAt = trialEndsAt;
    await ctx.db.patch(existing._id, patch);
    return toRecord({ ...existing, ...patch });
  },
});
