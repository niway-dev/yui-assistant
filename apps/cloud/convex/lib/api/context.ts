/** What every `/api/v1` handler gets, and the sign-in check the private routes share. */
import { ORPCError, os } from "@orpc/server";

import type { ActionCtx } from "../../_generated/server";
import { getSession } from "../../auth";
import type { Env } from "../env";

export interface ApiContext {
  ctx: ActionCtx;
  env: Env;
  headers: Headers;
}

export const authMiddleware = os.$context<ApiContext>().middleware(async ({ context, next }) => {
  // `getSession` also drops unsigned bearer tokens (see lib/bearer.ts).
  const session = await getSession(context.ctx, context.headers);
  if (!session?.user) throw new ORPCError("UNAUTHORIZED");
  return next({ context: { user: session.user, userId: session.user.id } });
});
