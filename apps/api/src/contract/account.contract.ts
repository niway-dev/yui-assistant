import { z } from "zod";
import { oc } from "@orpc/contract";
import {
  accountTrialSchema,
  accountViewSchema,
  deviceViewSchema,
  planKindSchema,
  planViewSchema,
} from "@invisible-assistant/domain/schemas";

/**
 * Website account: the signed-in user's plan and seats. All procedures require a
 * session. Unlike `todo`, these return the payload directly (no `{ data, error }`
 * envelope); failures are oRPC errors (401 UNAUTHORIZED, 403 FORBIDDEN, 404 NOT_FOUND).
 */
export const accountContract = {
  get: oc.route({ method: "GET", path: "/account" }).output(accountViewSchema),

  /**
   * Creates the plan on first call, switches License <-> Cloud afterwards. Answers 403 while
   * `PLAN_SELECTION_OPEN` is false (billing is not live).
   */
  selectPlan: oc
    .route({ method: "PUT", path: "/account/plan" })
    .input(z.object({ kind: planKindSchema }))
    .output(planViewSchema),

  /** 404 when the user has no plan yet. Answers 403 first while `PLAN_SELECTION_OPEN` is false. */
  cancelPlan: oc.route({ method: "POST", path: "/account/plan/cancel" }).output(planViewSchema),

  /**
   * Claims one useful session for the signed-in account (ADR-0095). Idempotent by
   * `claimId`; always answers 200 with the account's current trial, including when the
   * 5 sessions are already spent or another Mac won a race for the last slot.
   */
  claimTrial: oc
    .route({ method: "POST", path: "/account/trial/claims" })
    // Lower-cased so one id spelled two ways cannot take two sessions.
    .input(z.object({ claimId: z.uuid().toLowerCase() }))
    .output(accountTrialSchema),
};

/** Macs signed in to the account. Activation from the Mac app is not part of this API yet. */
export const devicesContract = {
  list: oc.route({ method: "GET", path: "/devices" }).output(z.array(deviceViewSchema)),

  /** Signs the Mac out and frees its seat. 404 when it is not the user's or already signed out. */
  revoke: oc
    .route({ method: "POST", path: "/devices/{id}/revoke" })
    .input(z.object({ id: z.string() }))
    .output(z.object({ ok: z.literal(true) })),
};
