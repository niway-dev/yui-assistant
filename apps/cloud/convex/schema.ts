import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Yui's Convex tables. Better Auth's own tables live in its component.
 *
 * Times are numbers in milliseconds. `rateLimits` stores only hashed keys, never a raw IP address
 * or email (see `lib/authRateLimit.ts`).
 */
export default defineSchema({
  rateLimits: defineTable({
    key: v.string(),
    count: v.number(),
    expiresAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_expires", ["expiresAt"]),
});
