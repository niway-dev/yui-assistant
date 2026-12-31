import type { Infer } from "convex/values";
import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";

export const trialSessionRecord = v.object({
  id: v.string(),
  userId: v.string(),
  claimId: v.string(),
  slot: v.number(),
  createdAt: v.number(),
});

export type TrialSessionRecord = Infer<typeof trialSessionRecord>;

function toRecord(doc: Doc<"trialSessions">): TrialSessionRecord {
  return {
    id: doc._id as string,
    userId: doc.userId,
    claimId: doc.claimId,
    slot: doc.slot,
    createdAt: doc.createdAt,
  };
}

/** The user's claimed sessions, ordered by slot. */
export const listByUserId = internalQuery({
  args: { userId: v.string() },
  returns: v.array(trialSessionRecord),
  handler: async (ctx, { userId }) => {
    const rows = await ctx.db
      .query("trialSessions")
      .withIndex("by_user_slot", (q) => q.eq("userId", userId))
      .collect();
    return rows.map(toRecord);
  },
});

/**
 * Claims `slot` for `claimId`, or returns null when the user already holds that slot or claim.
 * Convex mutations are serializable, so the check and the insert cannot race another Mac.
 */
export const insertIfFree = internalMutation({
  args: { userId: v.string(), claimId: v.string(), slot: v.number(), createdAt: v.number() },
  returns: v.union(trialSessionRecord, v.null()),
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("trialSessions")
      .withIndex("by_user_slot", (q) => q.eq("userId", args.userId))
      .collect();
    if (rows.some((row) => row.slot === args.slot || row.claimId === args.claimId)) return null;
    const id = await ctx.db.insert("trialSessions", args);
    return { id: id as string, ...args };
  },
});
