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

  /**
   * Per-user monotonic sequence for Cloud Sync cursors (docs/features/cloud-sync.md). Kept
   * separate from `syncDocuments` so a purge or delete-remote never rewinds
   * the cursor clients already hold.
   */
  syncMeta: defineTable({
    userId: v.string(),
    lastSeq: v.number(),
  }).index("by_user", ["userId"]),

  /** Synced user documents (profiles, scripts, meetings, finalized session bundles) with optimistic concurrency. */
  syncDocuments: defineTable({
    userId: v.string(),
    docId: v.string(),
    kind: v.union(
      v.literal("profile"),
      v.literal("checklist"),
      v.literal("note"),
      v.literal("script"),
      v.literal("meeting"),
      v.literal("session"),
    ),
    path: v.string(),
    content: v.string(),
    contentHash: v.string(),
    /** Large `events.jsonl` blobs (sessions) live in Convex file storage, never inline. */
    storageId: v.optional(v.id("_storage")),
    serverSeq: v.number(),
    deletedAt: v.union(v.number(), v.null()),
    updatedAt: v.number(),
    updatedByDeviceId: v.string(),
  })
    .index("by_user", ["userId"])
    .index("by_user_doc", ["userId", "docId"])
    .index("by_user_seq", ["userId", "serverSeq"])
    .index("by_user_path", ["userId", "path"]),

  /**
   * Confidential purge markers: a profile marked confidential is deleted from
   * `syncDocuments` and future pushes for it are refused, without a delete
   * tombstone reaching another Mac.
   */
  syncExclusions: defineTable({
    userId: v.string(),
    scope: v.union(v.literal("profile"), v.literal("script"), v.literal("meeting")),
    key: v.string(),
    excludedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_scope_key", ["userId", "scope", "key"]),

  /** Ownership ledger for uploaded sync blobs, so another account can never attach or read one. */
  syncBlobs: defineTable({
    userId: v.string(),
    docId: v.string(),
    /** Profile the session belongs to, so a profile purge also removes unattached uploads. */
    profileSlug: v.optional(v.string()),
    storageId: v.id("_storage"),
    size: v.number(),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_storage", ["userId", "storageId"])
    .index("by_user_doc", ["userId", "docId"]),
});
