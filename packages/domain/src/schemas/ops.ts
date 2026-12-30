import { z } from "zod";
import { planKindSchema, planStatusSchema } from "./account";

/** Yui Ops feature flag contracts (ADR 0095). */

export const opsFlagDecisionSchema = z.enum(["on", "off"]);
/** Bare decision map returned by ops `GET /internal/flag-decisions`. */
export const opsFlagDecisionsSchema = z.record(z.string(), opsFlagDecisionSchema);

/** Client-facing `GET /api/v1/flags` response from Yui Cloud (wraps `opsFlagDecisionsSchema`). */
export const opsFlagsResponseSchema = z.object({
  available: z.boolean(),
  flags: opsFlagDecisionsSchema,
});

/** A Yui Cloud account as the directory lookup returns it. */
export const opsDirectoryUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
});

export const opsPlanSummarySchema = z.object({
  kind: planKindSchema,
  status: planStatusSchema,
  trialEndsAt: z.number().nullable(),
  updatedAt: z.number(),
});

export const opsDeviceSchema = z.object({
  deviceId: z.string(),
  name: z.string(),
  osVersion: z.string(),
  appVersion: z.string(),
  lastCheckAt: z.number(),
  revokedAt: z.number().nullable(),
  createdAt: z.number(),
});

export const opsPersonSummarySchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  createdAt: z.number(),
  blocked: z.boolean(),
  plan: opsPlanSummarySchema.nullable(),
  activeDeviceCount: z.number().int().nonnegative(),
});

export const opsPersonDetailSchema = opsPersonSummarySchema.extend({
  devices: z.array(opsDeviceSchema),
});

export const opsPeopleListResponseSchema = z.object({
  people: z.array(opsPersonSummarySchema),
  nextCursor: z.string().nullable(),
});

export const opsPersonDetailResponseSchema = z.object({
  person: opsPersonDetailSchema.nullable(),
});

export const opsBlockResultSchema = z.object({
  found: z.boolean(),
});

export const opsPlanSetInputSchema = z.object({
  userId: z.string().min(1).max(128),
  kind: planKindSchema,
  status: planStatusSchema,
  trialEndsAt: z.number().int().nullable(),
});

export const opsPlanResultSchema = z.object({
  found: z.boolean(),
  plan: opsPlanSummarySchema.nullable(),
});

export const opsDeviceRevokeResultSchema = z.object({
  found: z.boolean(),
  alreadyRevoked: z.boolean(),
});

export type OpsFlagDecision = z.infer<typeof opsFlagDecisionSchema>;
export type OpsFlagDecisions = z.infer<typeof opsFlagDecisionsSchema>;
export type OpsFlagsResponse = z.infer<typeof opsFlagsResponseSchema>;
export type OpsDirectoryUser = z.infer<typeof opsDirectoryUserSchema>;
export type OpsPlanSummary = z.infer<typeof opsPlanSummarySchema>;
export type OpsDevice = z.infer<typeof opsDeviceSchema>;
export type OpsPersonSummary = z.infer<typeof opsPersonSummarySchema>;
export type OpsPersonDetail = z.infer<typeof opsPersonDetailSchema>;
export type OpsPeopleListResponse = z.infer<typeof opsPeopleListResponseSchema>;
export type OpsPersonDetailResponse = z.infer<typeof opsPersonDetailResponseSchema>;
export type OpsBlockResult = z.infer<typeof opsBlockResultSchema>;
export type OpsPlanSetInput = z.infer<typeof opsPlanSetInputSchema>;
export type OpsPlanResult = z.infer<typeof opsPlanResultSchema>;
export type OpsDeviceRevokeResult = z.infer<typeof opsDeviceRevokeResultSchema>;
