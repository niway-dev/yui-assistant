/**
 * `/api/v1` over HTTP actions: Yui's account and devices contract served by oRPC's OpenAPI
 * handler, behind the web Worker proxy secret, CSRF guard and bearer-token normalizer.
 */
import { oc } from "@orpc/contract";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { implement, onError, ORPCError } from "@orpc/server";

import { httpAction, type ActionCtx } from "../../_generated/server";
import { withoutUnsignedBearer } from "../bearer";
import { csrfGuard, DESKTOP_TRUSTED_ORIGIN } from "../csrf";
import { ConfigError, getEnv, type Env } from "../env";
import { jsonNotFound, proxyForbidden, serverNotConfigured } from "../http";
import { verifyProxySecret } from "../proxyAuth";
import { accountContract, accountRouter } from "./account";
import type { ApiContext } from "./context";
import { devicesContract, devicesRouter } from "./devices";
import { handleSyncBlobRequest, syncContract, syncRouter } from "./sync";

const contract = oc.router({
  account: accountContract,
  devices: devicesContract,
  sync: syncContract,
});
const impl = implement(contract).$context<ApiContext>();

const router = impl.router({
  account: accountRouter,
  devices: devicesRouter,
  sync: syncRouter,
});

const openApi = new OpenAPIHandler(router, {
  interceptors: [
    onError((error) => {
      if (error instanceof ORPCError) return;
      console.error(
        JSON.stringify({
          name: "api.failed",
          error: error instanceof Error ? error.name : "unknown",
        }),
      );
    }),
  ],
});

const PRIVATE = "private, no-store";

async function answer(ctx: ActionCtx, request: Request): Promise<Response> {
  let env: Env;
  try {
    env = getEnv();
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    return serverNotConfigured(err);
  }

  if (!(await verifyProxySecret(request.headers, env.proxySecret))) return proxyForbidden();

  let headers = withoutUnsignedBearer(request.headers);
  const trustedOrigins = [
    new URL(env.betterAuthUrl).origin,
    ...env.corsOrigins,
    DESKTOP_TRUSTED_ORIGIN,
  ];
  const csrf = csrfGuard(request.method, headers, trustedOrigins);
  if (csrf.refusal) return csrf.refusal;
  if (csrf.stripCookies) {
    headers = new Headers(headers);
    headers.delete("cookie");
  }
  const clean = headers === request.headers ? request : new Request(request, { headers });
  const blobResponse = await handleSyncBlobRequest(ctx, clean, headers);
  if (blobResponse) return blobResponse;
  const { matched, response } = await openApi.handle(clean, {
    prefix: "/api/v1",
    context: { ctx, env, headers },
  });
  return matched ? response : jsonNotFound();
}

/** No answer under `/api/v1` may be kept by a shared cache: most depend on who is signed in. */
function uncached(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", PRIVATE);
  return new Response(response.body, { status: response.status, headers });
}

export const apiV1 = httpAction(async (ctx, request) => uncached(await answer(ctx, request)));
