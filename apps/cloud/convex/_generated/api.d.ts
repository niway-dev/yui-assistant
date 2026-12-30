/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as http from "../http.js";
import type * as lib_authRateLimit from "../lib/authRateLimit.js";
import type * as lib_bearer from "../lib/bearer.js";
import type * as lib_env from "../lib/env.js";
import type * as lib_http from "../lib/http.js";
import type * as lib_magicLink from "../lib/magicLink.js";
import type * as lib_proxyAuth from "../lib/proxyAuth.js";
import type * as rateLimits from "../rateLimits.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  crons: typeof crons;
  http: typeof http;
  "lib/authRateLimit": typeof lib_authRateLimit;
  "lib/bearer": typeof lib_bearer;
  "lib/env": typeof lib_env;
  "lib/http": typeof lib_http;
  "lib/magicLink": typeof lib_magicLink;
  "lib/proxyAuth": typeof lib_proxyAuth;
  rateLimits: typeof rateLimits;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("@convex-dev/better-auth/_generated/component.js").ComponentApi<"betterAuth">;
};
