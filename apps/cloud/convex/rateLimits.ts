import { v } from "convex/values";

import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

/** Rows removed per transaction, well under Convex's mutation limits. */
const BATCH = 200;

/** Takes one unit from the key's fixed window, unless it is full. */
export const consume = internalMutation({
  args: { key: v.string(), windowMs: v.number(), max: v.number() },
  returns: v.object({ ok: v.boolean(), retryAfterMs: v.number() }),
  handler: async (ctx, { key, windowMs, max }) => {
    const now = Date.now();
    const row = await ctx.db
      .query("rateLimits")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (!row) {
      await ctx.db.insert("rateLimits", { key, count: 1, expiresAt: now + windowMs });
    } else if (row.expiresAt <= now) {
      await ctx.db.patch(row._id, { count: 1, expiresAt: now + windowMs });
    } else if (row.count >= max) {
      return { ok: false, retryAfterMs: row.expiresAt - now };
    } else {
      await ctx.db.patch(row._id, { count: row.count + 1 });
    }
    return { ok: true, retryAfterMs: 0 };
  },
});

/** Deletes expired rate-limit windows; reschedules itself while a batch is full. */
export const pruneExpired = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const rows = await ctx.db
      .query("rateLimits")
      .withIndex("by_expires", (q) => q.lte("expiresAt", now))
      .take(BATCH);
    for (const row of rows) await ctx.db.delete(row._id);
    if (rows.length === BATCH) {
      await ctx.scheduler.runAfter(0, internal.rateLimits.pruneExpired, {});
    }
    return null;
  },
});
