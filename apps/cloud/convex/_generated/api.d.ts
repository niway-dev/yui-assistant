/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accountPlans from "../accountPlans.js";
import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as devices from "../devices.js";
import type * as featureRegistry from "../featureRegistry.js";
import type * as http from "../http.js";
import type * as identity from "../identity.js";
import type * as lib_accountRepository from "../lib/accountRepository.js";
import type * as lib_api_account from "../lib/api/account.js";
import type * as lib_api_context from "../lib/api/context.js";
import type * as lib_api_devices from "../lib/api/devices.js";
import type * as lib_api_http from "../lib/api/http.js";
import type * as lib_api_sync from "../lib/api/sync.js";
import type * as lib_authRateLimit from "../lib/authRateLimit.js";
import type * as lib_bearer from "../lib/bearer.js";
import type * as lib_csrf from "../lib/csrf.js";
import type * as lib_deviceRepository from "../lib/deviceRepository.js";
import type * as lib_env from "../lib/env.js";
import type * as lib_http from "../lib/http.js";
import type * as lib_magicLink from "../lib/magicLink.js";
import type * as lib_proxyAuth from "../lib/proxyAuth.js";
import type * as lib_syncValidation from "../lib/syncValidation.js";
import type * as lib_trialSessionRepository from "../lib/trialSessionRepository.js";
import type * as rateLimits from "../rateLimits.js";
import type * as sync from "../sync.js";
import type * as trialSessions from "../trialSessions.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accountPlans: typeof accountPlans;
  auth: typeof auth;
  crons: typeof crons;
  devices: typeof devices;
  featureRegistry: typeof featureRegistry;
  http: typeof http;
  identity: typeof identity;
  "lib/accountRepository": typeof lib_accountRepository;
  "lib/api/account": typeof lib_api_account;
  "lib/api/context": typeof lib_api_context;
  "lib/api/devices": typeof lib_api_devices;
  "lib/api/http": typeof lib_api_http;
  "lib/api/sync": typeof lib_api_sync;
  "lib/authRateLimit": typeof lib_authRateLimit;
  "lib/bearer": typeof lib_bearer;
  "lib/csrf": typeof lib_csrf;
  "lib/deviceRepository": typeof lib_deviceRepository;
  "lib/env": typeof lib_env;
  "lib/http": typeof lib_http;
  "lib/magicLink": typeof lib_magicLink;
  "lib/proxyAuth": typeof lib_proxyAuth;
  "lib/syncValidation": typeof lib_syncValidation;
  "lib/trialSessionRepository": typeof lib_trialSessionRepository;
  rateLimits: typeof rateLimits;
  sync: typeof sync;
  trialSessions: typeof trialSessions;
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
  adminKit: import("niway-admin-kit-convex/_generated/component.js").ComponentApi<"adminKit">;
};
