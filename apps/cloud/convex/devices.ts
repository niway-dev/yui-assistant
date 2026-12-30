import type { Infer } from "convex/values";
import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";

export const deviceRecord = v.object({
  id: v.string(),
  deviceId: v.string(),
  userId: v.string(),
  name: v.string(),
  osVersion: v.string(),
  appVersion: v.string(),
  lastCheckAt: v.number(),
  revokedAt: v.union(v.number(), v.null()),
  createdAt: v.number(),
});

export type DeviceRecord = Infer<typeof deviceRecord>;

/** Upper bound on device rows a user can own, so account deletion stays a bounded transaction. */
export const MAX_DEVICES_PER_USER = 50;

function toRecord(doc: Doc<"devices">): DeviceRecord {
  return {
    id: doc._id as string,
    deviceId: doc.deviceId,
    userId: doc.userId,
    name: doc.name,
    osVersion: doc.osVersion,
    appVersion: doc.appVersion,
    lastCheckAt: doc.lastCheckAt,
    revokedAt: doc.revokedAt,
    createdAt: doc.createdAt,
  };
}

function newDeviceId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export const listActiveByUserId = internalQuery({
  args: { userId: v.string() },
  returns: v.array(deviceRecord),
  handler: async (ctx, { userId }) => {
    const rows = await ctx.db
      .query("devices")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return rows
      .filter((row) => row.revokedAt === null)
      .sort((a, b) => b.lastCheckAt - a.lastCheckAt)
      .map(toRecord);
  },
});

export const countActiveByUserId = internalQuery({
  args: { userId: v.string() },
  returns: v.number(),
  handler: async (ctx, { userId }) => {
    const rows = await ctx.db
      .query("devices")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return rows.filter((row) => row.revokedAt === null).length;
  },
});

export const create = internalMutation({
  args: {
    userId: v.string(),
    deviceId: v.optional(v.string()),
    name: v.string(),
    osVersion: v.string(),
    appVersion: v.string(),
    lastCheckAt: v.number(),
    createdAt: v.optional(v.number()),
  },
  returns: deviceRecord,
  handler: async (ctx, args) => {
    const deviceId = args.deviceId ?? newDeviceId();
    const existing = await ctx.db
      .query("devices")
      .withIndex("by_user_device", (q) => q.eq("userId", args.userId).eq("deviceId", deviceId))
      .unique();
    if (existing) throw new Error("device already exists for user");
    const createdAt = args.createdAt ?? Date.now();
    const id = await ctx.db.insert("devices", {
      deviceId,
      userId: args.userId,
      name: args.name,
      osVersion: args.osVersion,
      appVersion: args.appVersion,
      lastCheckAt: args.lastCheckAt,
      revokedAt: null,
      createdAt,
    });
    return {
      id: id as string,
      deviceId,
      userId: args.userId,
      name: args.name,
      osVersion: args.osVersion,
      appVersion: args.appVersion,
      lastCheckAt: args.lastCheckAt,
      revokedAt: null,
      createdAt,
    };
  },
});

/** Registers a new Mac or records a check-in for an existing active one. */
export const registerOrCheckIn = internalMutation({
  args: {
    userId: v.string(),
    deviceId: v.optional(v.string()),
    name: v.string(),
    osVersion: v.string(),
    appVersion: v.string(),
    now: v.number(),
  },
  returns: v.union(
    v.object({ kind: v.literal("ok"), device: deviceRecord }),
    v.object({ kind: v.literal("revoked") }),
    v.object({ kind: v.literal("limit") }),
  ),
  handler: async (ctx, { userId, deviceId: requestedId, name, osVersion, appVersion, now }) => {
    const deviceId = requestedId ?? newDeviceId();
    const existing = await ctx.db
      .query("devices")
      .withIndex("by_user_device", (q) => q.eq("userId", userId).eq("deviceId", deviceId))
      .unique();
    if (existing) {
      if (existing.revokedAt !== null) return { kind: "revoked" as const };
      const patch = { name, osVersion, appVersion, lastCheckAt: now };
      await ctx.db.patch(existing._id, patch);
      return { kind: "ok" as const, device: toRecord({ ...existing, ...patch }) };
    }
    const rows = await ctx.db
      .query("devices")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(MAX_DEVICES_PER_USER);
    if (rows.length >= MAX_DEVICES_PER_USER) return { kind: "limit" as const };
    const id = await ctx.db.insert("devices", {
      deviceId,
      userId,
      name,
      osVersion,
      appVersion,
      lastCheckAt: now,
      revokedAt: null,
      createdAt: now,
    });
    return {
      kind: "ok" as const,
      device: {
        id: id as string,
        deviceId,
        userId,
        name,
        osVersion,
        appVersion,
        lastCheckAt: now,
        revokedAt: null,
        createdAt: now,
      },
    };
  },
});

export const revoke = internalMutation({
  args: { id: v.string(), userId: v.string(), at: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { id, userId, at }) => {
    const deviceId = ctx.db.normalizeId("devices", id);
    if (!deviceId) return false;
    const row = await ctx.db.get(deviceId);
    if (!row || row.userId !== userId || row.revokedAt !== null) return false;
    await ctx.db.patch(deviceId, { revokedAt: at });
    return true;
  },
});
