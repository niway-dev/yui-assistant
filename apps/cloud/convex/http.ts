import { httpRouter } from "convex/server";
import { roleAdminCheck } from "niway-admin-kit";
import { featuresDefinition } from "niway-admin-kit/features/definition";
import {
  convexHost,
  createConvexComponentStore,
  mountConvexHttpRoutes,
} from "niway-admin-kit-convex";

import { components } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { authComponent, createAuth } from "./auth";
import { featureRegistry } from "./featureRegistry";
import { identity } from "./identity";
import { apiV1 } from "./lib/api/http";
import { getAdminKitSecret, getEnv } from "./lib/env";
import { jsonNotFound, jsonResponse, proxyForbidden, serverNotConfigured } from "./lib/http";
import { verifyProxySecret } from "./lib/proxyAuth";

const http = httpRouter();

// `/api/auth/*`: `createAuth`'s handler wraps every request with the `PROXY_SECRET` check,
// per-IP and per-email email-sending rate limits, and `withoutUnsignedBearer`.
authComponent.registerRoutes(http, createAuth);

// `/api/admin-kit/*`: backed by the isolated `components.adminKit` Convex component.
// `components.adminKit.store.{read,write}` are never exposed via public queries/mutations;
// every route enforces `roleAdminCheck()` via `mountConvexHttpRoutes`.
const adminKitHost = convexHost({
  store: createConvexComponentStore(components.adminKit),
  identity,
  secret: () => getAdminKitSecret(),
});

mountConvexHttpRoutes(http, {
  addons: [featuresDefinition({ host: adminKitHost, registry: featureRegistry })],
  runtime: {
    identity: adminKitHost,
    admin: roleAdminCheck(),
    request: adminKitHost.request,
    logger: adminKitHost.logger,
  },
  httpAction,
});

const health = httpAction(async (_ctx, request) => {
  let env;
  try {
    env = getEnv();
  } catch (err) {
    return serverNotConfigured(err as Error);
  }
  if (!(await verifyProxySecret(request.headers, env.proxySecret))) return proxyForbidden();
  return jsonResponse({ status: "healthy", timestamp: new Date().toISOString() });
});
http.route({ path: "/api/v1/health", method: "GET", handler: health });

const notFound = httpAction(async () => jsonNotFound());

// An exact path wins over a prefix, and the longest prefix wins, so what the auth routes and
// `/api/v1/health` do not take answers a JSON 404.
for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const) {
  http.route({ pathPrefix: "/api/v1/", method, handler: apiV1 });
  for (const path of ["/api", "/api/auth", "/api/v1"]) {
    http.route({ path, method, handler: notFound });
  }
  http.route({ pathPrefix: "/api/", method, handler: notFound });
}

export default http;
