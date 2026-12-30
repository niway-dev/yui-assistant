/**
 * Better Auth on Convex.
 *
 * `createAuth` also runs while `http.ts` loads, with an empty context and no variables set, only
 * to read the routes. So it never throws there: the variables are checked when a request arrives,
 * and a deployment with invalid ones answers every auth request with 503.
 */
import { electron } from "@better-auth/electron";
import { createClient, type AuthFunctions, type GenericCtx } from "@convex-dev/better-auth";
import { convex } from "@convex-dev/better-auth/plugins";
import { betterAuth, type BetterAuthOptions } from "better-auth/minimal";
import { bearer, magicLink } from "better-auth/plugins";

import { components, internal } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import authConfig from "./auth.config";
import {
  AUTH_EMAIL_IP_LIMIT,
  AUTH_EMAIL_TARGET_LIMIT,
  authPath,
  emailRateLimitKey,
  ipRateLimitKey,
  isEmailSendingAuthRequest,
  targetEmail,
  tooManyRequests,
} from "./lib/authRateLimit";
import { withoutUnsignedBearer } from "./lib/bearer";
import { getEnv, type Env } from "./lib/env";
import { proxyForbidden, serverNotConfigured } from "./lib/http";
import { createMagicLinkSender, MAGIC_LINK_EXPIRES_IN_SECONDS } from "./lib/magicLink";
import { verifyProxySecret } from "./lib/proxyAuth";
import { deleteUserData } from "./users";

const authFunctions: AuthFunctions = internal.auth;

/** Apple posts its callback from this origin, so it must be trusted when Apple is on. */
const APPLE_ID_ORIGIN = "https://appleid.apple.com";

/**
 * Desktop sign-in contract with `apps/desktop` (ADR-0059). These values match
 * `packages/infra-auth/src/config/desktop-auth.ts`; changing one is a release-coupled change.
 */
const DESKTOP_CLIENT_ID = "yui-desktop";
const DESKTOP_TRUSTED_ORIGIN = "yui:/";
const DESKTOP_CODE_EXPIRES_IN_SECONDS = 300;
const AUTH_ERROR_URL = "/login";

/** Session lifetime, matching the web app's existing sessions. */
const SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 30;
const SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24;

export const authComponent = createClient<DataModel>(components.betterAuth, {
  authFunctions,
  triggers: {
    user: {
      onDelete: async (ctx, user) => {
        await deleteUserData(ctx, user._id);
      },
    },
  },
});

export const { onCreate, onUpdate, onDelete } = authComponent.triggersApi();

const canRunMutations = (
  ctx: GenericCtx<DataModel>,
): ctx is Extract<typeof ctx, { runMutation: unknown }> =>
  "runMutation" in ctx && typeof ctx.runMutation === "function";

/**
 * Public routes Convex's JWT verifier fetches directly from `*.convex.site`, so they carry no
 * `X-Yui-Proxy-Secret` header from the `apps/web` Worker.
 */
const PUBLIC_AUTH_PATHS = new Set([
  "/api/auth/convex/jwks",
  "/api/auth/convex/.well-known/openid-configuration",
]);

function isPublicAuthRoute(method: string, url: string): boolean {
  const upper = method.toUpperCase();
  if (upper !== "GET" && upper !== "HEAD") return false;
  return PUBLIC_AUTH_PATHS.has(new URL(url).pathname);
}

/** What the route table is read with when there are no variables yet. It serves no request. */
const PLACEHOLDER_ENV: Env = {
  authSecret: "placeholder-while-loading-routes-0000",
  betterAuthUrl: "http://localhost",
  proxySecret: "placeholder-while-loading-routes-0000",
  corsOrigins: [],
  google: null,
  github: null,
  apple: null,
  email: null,
};

function socialProviders(env: Env): NonNullable<BetterAuthOptions["socialProviders"]> {
  const providers: NonNullable<BetterAuthOptions["socialProviders"]> = {};
  if (env.google) {
    providers.google = {
      ...env.google,
      // Choose an account on every sign-in instead of using whichever Google account is open.
      prompt: "select_account",
      // Yui only uses the redirect flow; close the idToken sign-in path.
      disableIdTokenSignIn: true,
    };
  }
  if (env.github) {
    providers.github = { ...env.github };
  }
  if (env.apple) {
    providers.apple = {
      clientId: env.apple.clientId,
      clientSecret: env.apple.clientSecret,
      ...(env.apple.appBundleIdentifier
        ? { appBundleIdentifier: env.apple.appBundleIdentifier }
        : {}),
    };
  }
  return providers;
}

function authOptions(ctx: GenericCtx<DataModel>, env: Env) {
  const social = socialProviders(env);

  return {
    appName: "Yui",
    secret: env.authSecret,
    // The public web origin, not this Convex deployment or forwarded host headers, so OAuth
    // redirects and the state cookie belong to askyui.app (which proxies `/api/auth/*`).
    baseURL: env.betterAuthUrl,
    trustedOrigins: [
      env.betterAuthUrl,
      ...env.corsOrigins,
      ...(social.apple ? [APPLE_ID_ORIGIN] : []),
      DESKTOP_TRUSTED_ORIGIN,
    ],
    database: authComponent.adapter(ctx),
    account: { encryptOAuthTokens: true },
    session: {
      expiresIn: SESSION_EXPIRES_IN_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
    },
    // Sign-in is by emailed link or OAuth only (ADR-0058).
    emailAndPassword: { enabled: false },
    socialProviders: social,
    onAPIError: { errorURL: AUTH_ERROR_URL },
    // Counted in `rateLimits` instead: see lib/authRateLimit.ts.
    rateLimit: { enabled: false },
    advanced: {
      defaultCookieAttributes: {
        sameSite: "none",
        secure: true,
        httpOnly: true,
      },
    },
  } satisfies BetterAuthOptions;
}

function authPlugins(sendMagicLink: ReturnType<typeof createMagicLinkSender>) {
  return [
    // Also listed by the Convex plugin without `requireSignature`: see lib/bearer.ts.
    bearer({ requireSignature: true }),
    electron({
      clientID: DESKTOP_CLIENT_ID,
      codeExpiresIn: DESKTOP_CODE_EXPIRES_IN_SECONDS,
    }),
    magicLink({
      expiresIn: MAGIC_LINK_EXPIRES_IN_SECONDS,
      sendMagicLink: ({ email, url }) => sendMagicLink({ email, url }),
    }),
    convex({ authConfig }),
  ];
}

export function createAuth(ctx: GenericCtx<DataModel>) {
  let env = PLACEHOLDER_ENV;
  let configError: Error | null = null;
  try {
    env = getEnv();
  } catch (err) {
    configError = err as Error;
  }

  const options = {
    ...authOptions(ctx, env),
    plugins: authPlugins(createMagicLinkSender(env)),
  };
  const auth = betterAuth(options);

  const handler = async (incoming: Request): Promise<Response> => {
    if (configError) return serverNotConfigured(configError);
    if (
      !isPublicAuthRoute(incoming.method, incoming.url) &&
      !(await verifyProxySecret(incoming.headers, env.proxySecret))
    ) {
      return proxyForbidden();
    }

    const headers = withoutUnsignedBearer(incoming.headers);
    const request = headers === incoming.headers ? incoming : new Request(incoming, { headers });

    const path = authPath(request.url);
    if (isEmailSendingAuthRequest(request.method, path) && canRunMutations(ctx)) {
      const ipKey = await ipRateLimitKey(request.headers);
      const ipVerdict = await ctx.runMutation(internal.rateLimits.consume, {
        key: ipKey,
        ...AUTH_EMAIL_IP_LIMIT,
      });
      if (!ipVerdict.ok) return tooManyRequests(ipVerdict.retryAfterMs);

      const email = await targetEmail(request);
      if (email !== null) {
        const emailKey = await emailRateLimitKey(email);
        const emailVerdict = await ctx.runMutation(internal.rateLimits.consume, {
          key: emailKey,
          ...AUTH_EMAIL_TARGET_LIMIT,
        });
        if (!emailVerdict.ok) return tooManyRequests(emailVerdict.retryAfterMs);
      }
    }

    return auth.handler(request);
  };

  return { ...auth, handler };
}

/**
 * Direct session lookup for Convex functions: runs caller headers through `withoutUnsignedBearer`
 * just like the HTTP handler, so a bare session id never authenticates.
 */
export async function getSession(ctx: GenericCtx<DataModel>, headers: Headers) {
  // Validate the deployment variables first so an invalid deployment never verifies a session
  // against PLACEHOLDER_ENV's secret.
  getEnv();
  const auth = createAuth(ctx);
  return auth.api.getSession({ headers: withoutUnsignedBearer(headers) });
}
