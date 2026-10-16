import { z } from "zod";
import { PLAN_KINDS, PLAN_STATUSES } from "../constants";

export const DEVICE_STATUSES = ["active", "offline", "expired"] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

export const planKindSchema = z.enum(PLAN_KINDS);
export const planStatusSchema = z.enum(PLAN_STATUSES);
export const deviceStatusSchema = z.enum(DEVICE_STATUSES);

/** A user's plan as stored. One per user. */
export const accountPlanSchema = z.object({
  id: z.string(),
  userId: z.string(),
  kind: planKindSchema,
  status: planStatusSchema,
  /** Null until the first Mac activation starts the trial. */
  trialEndsAt: z.date().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

/** A Mac signed in to a user's account, as stored. */
export const deviceSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  osVersion: z.string(),
  appVersion: z.string(),
  lastCheckAt: z.date(),
  /** Set when the user signs the Mac out; a revoked Mac no longer holds a seat. */
  revokedAt: z.date().nullable(),
  createdAt: z.date(),
});

export const createDeviceSchema = deviceSchema
  .pick({ userId: true, name: true, osVersion: true, appVersion: true, lastCheckAt: true })
  .extend({ createdAt: z.date().optional() });

// --- Wire shapes (the oRPC contract returns these; dates are ISO strings) ---

export const planViewSchema = z.object({
  kind: planKindSchema,
  status: planStatusSchema,
  trialEndsAt: z.string().nullable(),
  priceMonthlyUsd: z.number(),
});

export const accountViewSchema = z.object({
  user: z.object({ id: z.string(), email: z.string(), name: z.string().nullable() }),
  plan: planViewSchema.nullable(),
  seats: z.object({ used: z.number(), included: z.number() }),
});

export const deviceViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  osVersion: z.string(),
  appVersion: z.string(),
  lastCheckAt: z.string(),
  status: deviceStatusSchema,
  graceDaysLeft: z.number().nullable(),
});

export type AccountPlan = z.infer<typeof accountPlanSchema>;
export type Device = z.infer<typeof deviceSchema>;
export type CreateDevice = z.infer<typeof createDeviceSchema>;
export type PlanView = z.infer<typeof planViewSchema>;
export type AccountView = z.infer<typeof accountViewSchema>;
export type DeviceView = z.infer<typeof deviceViewSchema>;
