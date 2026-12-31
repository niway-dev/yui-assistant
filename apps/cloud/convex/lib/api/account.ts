/** The signed-in account's routes (`/api/v1/account*`). */
import {
  cancelPlan,
  claimTrialSession,
  getAccount,
  selectPlan,
  type AccountRepos,
} from "@invisible-assistant/application";
import { PLAN_SELECTION_OPEN } from "@invisible-assistant/domain/constants";
import {
  accountTrialSchema,
  accountViewSchema,
  planKindSchema,
  planViewSchema,
} from "@invisible-assistant/domain/schemas";
import { oc } from "@orpc/contract";
import { implement, ORPCError } from "@orpc/server";
import { z } from "zod";

import { ConvexAccountPlanRepository } from "../accountRepository";
import { ConvexDeviceRepository } from "../deviceRepository";
import { ConvexTrialSessionRepository } from "../trialSessionRepository";
import { authMiddleware, type ApiContext } from "./context";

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
   * Claims one useful session for the signed-in account. Idempotent by `claimId`; always answers
   * 200 with the account's current trial, including when the free sessions are already spent or
   * another Mac won a race for the last slot.
   */
  claimTrial: oc
    .route({ method: "POST", path: "/account/trial/claims" })
    // Lower-cased so one id spelled two ways cannot take two sessions.
    .input(z.object({ claimId: z.uuid().toLowerCase() }))
    .output(accountTrialSchema),
};

function assertPlanSelectionOpen(): void {
  if (!PLAN_SELECTION_OPEN) {
    throw new ORPCError("FORBIDDEN", {
      message: "Plans open when billing starts. Yui is free during early access.",
    });
  }
}

const impl = implement(accountContract).$context<ApiContext>();

function repos(context: ApiContext): AccountRepos {
  return {
    plans: new ConvexAccountPlanRepository(context.ctx),
    devices: new ConvexDeviceRepository(context.ctx),
    trialSessions: new ConvexTrialSessionRepository(context.ctx),
  };
}

export const accountRouter = impl.router({
  get: impl.get.use(authMiddleware).handler(({ context }) =>
    getAccount({
      repos: repos(context),
      user: {
        id: context.user.id,
        email: context.user.email,
        name: context.user.name,
      },
    }),
  ),

  selectPlan: impl.selectPlan.use(authMiddleware).handler(({ input, context }) => {
    assertPlanSelectionOpen();
    return selectPlan({
      repos: repos(context),
      userId: context.userId,
      kind: input.kind,
      now: new Date(),
    });
  }),

  cancelPlan: impl.cancelPlan.use(authMiddleware).handler(async ({ context }) => {
    assertPlanSelectionOpen();
    const result = await cancelPlan({ repos: repos(context), userId: context.userId });
    if (result.error) throw new ORPCError("NOT_FOUND", { message: result.error.message });
    return result.data;
  }),

  claimTrial: impl.claimTrial
    .use(authMiddleware)
    .handler(({ input, context }) =>
      claimTrialSession({ repos: repos(context), userId: context.userId, claimId: input.claimId }),
    ),
});
