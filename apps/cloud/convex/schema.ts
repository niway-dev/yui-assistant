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

  /** One plan per user; uniqueness is enforced in `accountPlans.create` via `by_user`. */
  accountPlans: defineTable({
    userId: v.string(),
    kind: v.union(v.literal("license"), v.literal("cloud")),
    status: v.union(v.literal("trial"), v.literal("active"), v.literal("canceled")),
    trialEndsAt: v.union(v.number(), v.null()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  /**
   * One useful session an account spent on any of its Macs (the free trial). A slot and a claim id
   * are unique per user; `trialSessions.insertIfFree` enforces both.
   */
  trialSessions: defineTable({
    userId: v.string(),
    claimId: v.string(),
    slot: v.number(),
    createdAt: v.number(),
  }).index("by_user_slot", ["userId", "slot"]),

  /** Macs signed in to an account. A revoked Mac stays for history but frees its seat. */
  devices: defineTable({
    deviceId: v.string(),
    userId: v.string(),
    name: v.string(),
    osVersion: v.string(),
    appVersion: v.string(),
    lastCheckAt: v.number(),
    revokedAt: v.union(v.number(), v.null()),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_device", ["userId", "deviceId"]),
});
