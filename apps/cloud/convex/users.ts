import type { MutationCtx } from "./_generated/server";

/**
 * Runs inside the transaction that deletes the Better Auth user. Convex does not cascade deletes,
 * so app tables owned by the user are removed here as they are added: `accountPlans`,
 * `trialSessions`, `devices`, `syncDocuments`, `syncExclusions` and `syncMeta` (plus rate limits,
 * which hold hashed addresses rather than user ids). Every query is
 * bounded by an index on `userId`.
 *
 * Logs the deletion with ids only, never an email or name.
 */
export async function deleteUserData(ctx: MutationCtx, userId: string): Promise<void> {
  const plans = await ctx.db
    .query("accountPlans")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const plan of plans) await ctx.db.delete(plan._id);

  const trialSessions = await ctx.db
    .query("trialSessions")
    .withIndex("by_user_slot", (q) => q.eq("userId", userId))
    .collect();
  for (const trialSession of trialSessions) await ctx.db.delete(trialSession._id);

  const devices = await ctx.db
    .query("devices")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const device of devices) await ctx.db.delete(device._id);

  const documents = await ctx.db
    .query("syncDocuments")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const document of documents) await ctx.db.delete(document._id);

  const exclusions = await ctx.db
    .query("syncExclusions")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const exclusion of exclusions) await ctx.db.delete(exclusion._id);

  const syncMeta = await ctx.db
    .query("syncMeta")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const meta of syncMeta) await ctx.db.delete(meta._id);

  console.info(JSON.stringify({ name: "user.deleted", userId }));
}
