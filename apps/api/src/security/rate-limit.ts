import type { Context, MiddlewareHandler } from "hono";

/** The shape of a Workers Rate Limiting binding (`ratelimits` in wrangler.jsonc). */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/**
 * Better Auth endpoints that make this Worker send an email (or create a user row) for an
 * address chosen by an unauthenticated caller. Each one is an email-bombing and quota-burn lever.
 * Paths are relative to `/api/auth`.
 */
export const EMAIL_SENDING_AUTH_PATHS = [
  "/sign-in/magic-link",
  "/sign-in/email",
  "/sign-up/email",
  "/send-verification-email",
  "/forget-password",
  "/request-password-reset",
] as const;

export function isEmailSendingAuthRequest(method: string, pathname: string): boolean {
  if (method !== "POST") return false;
  const path = pathname.replace(/^\/api\/auth/, "").replace(/\/+$/, "");
  return (EMAIL_SENDING_AUTH_PATHS as readonly string[]).includes(path);
}

export interface AuthEmailRateLimiters {
  /** Limit per caller IP across all email-sending endpoints. */
  byIp?: RateLimiter;
  /** Limit per target address: a cooldown so one inbox cannot be flooded. */
  byEmail?: RateLimiter;
}

/** Only `cf-connecting-ip`: Cloudflare sets it. `x-forwarded-for` is caller-controlled, so a
 * fallback to it would hand an attacker a fresh IP-limit key per request. */
function callerIp(c: Context): string | null {
  return c.req.header("cf-connecting-ip") || null;
}

async function targetEmail(c: Context): Promise<string | null> {
  try {
    // Clone: Better Auth reads the body again.
    const body: unknown = await c.req.raw.clone().json();
    const email = (body as { email?: unknown } | null)?.email;
    return typeof email === "string" && email.length > 0 ? email.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

function tooMany(c: Context) {
  c.header("Retry-After", "60");
  return c.json(
    { code: "RATE_LIMITED", message: "Too many requests. Try again in a minute." },
    429,
  );
}

/**
 * Rate limits unauthenticated email-sending auth requests with Workers Rate Limiting bindings.
 * A missing binding (local dev, tests) lets the request through. An unknown IP skips the IP
 * limit rather than pooling every unknown caller under one key.
 */
export function authEmailRateLimit(
  getLimiters: (c: Context) => AuthEmailRateLimiters,
): MiddlewareHandler {
  return async (c, next) => {
    if (!isEmailSendingAuthRequest(c.req.method, new URL(c.req.url).pathname)) return next();

    const { byIp, byEmail } = getLimiters(c);

    const ip = callerIp(c);
    if (byIp && ip && !(await byIp.limit({ key: ip })).success) return tooMany(c);

    if (byEmail) {
      const email = await targetEmail(c);
      if (email && !(await byEmail.limit({ key: email })).success) return tooMany(c);
    }

    return next();
  };
}
