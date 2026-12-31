import { implement, ORPCError } from "@orpc/server";
import { PLAN_SELECTION_OPEN } from "@invisible-assistant/domain/constants";
import {
  cancelPlan,
  claimTrialSession,
  getAccount,
  listDevices,
  revokeDevice,
  selectPlan,
  type AccountRepos,
} from "@invisible-assistant/application";
import { createDatabaseClient } from "@invisible-assistant/infra-db/client";
import {
  AccountPlanRepository,
  DeviceRepository,
  TrialSessionRepository,
} from "@invisible-assistant/infra-db/repositories";
import { accountContract, devicesContract } from "../../contract/account.contract";
import { authMiddleware } from "../../middleware/auth";
import { env } from "../../env";

const db = createDatabaseClient(env.DATABASE_URL);
const repos: AccountRepos = {
  plans: new AccountPlanRepository(db),
  devices: new DeviceRepository(db),
  trialSessions: new TrialSessionRepository(db),
};

function assertPlanSelectionOpen() {
  if (!PLAN_SELECTION_OPEN) {
    throw new ORPCError("FORBIDDEN", {
      message: "Plans open when billing starts. Yui is free during early access.",
    });
  }
}

const accountImpl = implement(accountContract).$context<{ headers: Headers }>();

export const accountRouter = accountImpl.router({
  get: accountImpl.get
    .use(authMiddleware)
    .handler(({ context }) => getAccount({ repos, user: context.user })),

  selectPlan: accountImpl.selectPlan.use(authMiddleware).handler(({ input, context }) => {
    assertPlanSelectionOpen();
    return selectPlan({ repos, userId: context.user.id, kind: input.kind, now: new Date() });
  }),

  cancelPlan: accountImpl.cancelPlan.use(authMiddleware).handler(async ({ context }) => {
    assertPlanSelectionOpen();
    const result = await cancelPlan({ repos, userId: context.user.id });
    if (result.error) throw new ORPCError("NOT_FOUND", { message: result.error.message });
    return result.data;
  }),

  claimTrial: accountImpl.claimTrial
    .use(authMiddleware)
    .handler(({ input, context }) =>
      claimTrialSession({ repos, userId: context.user.id, claimId: input.claimId }),
    ),
});

const devicesImpl = implement(devicesContract).$context<{ headers: Headers }>();

export const devicesRouter = devicesImpl.router({
  list: devicesImpl.list
    .use(authMiddleware)
    .handler(({ context }) => listDevices({ repos, userId: context.user.id, now: new Date() })),

  revoke: devicesImpl.revoke.use(authMiddleware).handler(async ({ input, context }) => {
    const result = await revokeDevice({
      repos,
      userId: context.user.id,
      deviceId: input.id,
      now: new Date(),
    });
    if (result.error) throw new ORPCError("NOT_FOUND", { message: result.error.message });
    return result.data;
  }),
});
