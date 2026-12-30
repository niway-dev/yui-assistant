import { z } from "zod";
import { ACCOUNT_FREE_SESSIONS, PLAN_KINDS, PLAN_STATUSES, TRIAL_ENFORCEMENTS } from "../constants";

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

/** One useful session an account spent on any of its Macs (ADR-0095). */
export const trialSessionSchema = z.object({
  id: z.string(),
  userId: z.string(),
  /** Random UUID per session; the session id holds its call's timestamp and is never sent. */
  claimId: z.uuid(),
  /** 1 to 5, unique per user, so concurrent claims can race without a transaction. */
  slot: z.number().int().min(1).max(ACCOUNT_FREE_SESSIONS),
  createdAt: z.date(),
});

export const createTrialSessionSchema = trialSessionSchema
  .pick({ userId: true, claimId: true, slot: true })
  .extend({ createdAt: z.date().optional() });

// --- Wire shapes (the oRPC contract returns these; dates are ISO strings) ---

export const planViewSchema = z.object({
  kind: planKindSchema,
  status: planStatusSchema,
  trialEndsAt: z.string().nullable(),
  priceMonthlyUsd: z.number(),
});

/**
 * The account's free-session state, returned by `GET /account` and as the whole body of
 * `POST /account/trial/claims`. `claimIds` lets the desktop take the union with its own
 * unsent claims, so a lost reply never counts a session twice (ADR-0095).
 */
export const accountTrialSchema = z.object({
  included: z.literal(ACCOUNT_FREE_SESSIONS),
  claimIds: z.array(z.string()),
  enforcement: z.enum(TRIAL_ENFORCEMENTS),
});

export const accountViewSchema = z.object({
  user: z.object({ id: z.string(), email: z.string(), name: z.string().nullable() }),
  plan: planViewSchema.nullable(),
  seats: z.object({ used: z.number(), included: z.number() }),
  trial: accountTrialSchema,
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
export type TrialSession = z.infer<typeof trialSessionSchema>;
export type CreateTrialSession = z.infer<typeof createTrialSessionSchema>;
export type PlanView = z.infer<typeof planViewSchema>;
export type AccountTrial = z.infer<typeof accountTrialSchema>;
export type AccountView = z.infer<typeof accountViewSchema>;
export type DeviceView = z.infer<typeof deviceViewSchema>;
