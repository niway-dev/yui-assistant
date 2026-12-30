/**
 * Fixed-window rate limits for the auth routes that send email, stored in Convex (`rateLimits`)
 * because a Convex function has no memory between calls.
 *
 * Preserves both of Yui's existing limits from `apps/api/src/security/rate-limit.ts`:
 *
 * - per caller IP: 5 requests per 60 seconds across all email-sending endpoints;
 * - per target email: 1 request per 60 seconds, so one inbox cannot be flooded.
 *
 * Keys are SHA-256 hashes with a purpose prefix: the table never stores a raw IP address or email.
 * The caller address comes only from the trusted proxy header `X-Yui-Client-IP`; without it,
 * callers share one fail-closed `unknown` bucket instead of getting a fresh key.
 */
import { forwardedClientIp } from "./proxyAuth";

export interface RateLimit {
  windowMs: number;
  max: number;
}

const MINUTE = 60_000;

export const AUTH_EMAIL_IP_LIMIT: RateLimit = { windowMs: MINUTE, max: 5 };
export const AUTH_EMAIL_TARGET_LIMIT: RateLimit = { windowMs: MINUTE, max: 1 };

/** Auth endpoints that send an email (or create a user) for an address chosen by the caller. */
export const EMAIL_SENDING_AUTH_PATHS = [
  "/sign-in/magic-link",
  "/sign-in/email",
  "/sign-up/email",
  "/send-verification-email",
  "/forget-password",
  "/request-password-reset",
] as const;

/** Collapses duplicate and trailing slashes and strips the `/api/auth` mount prefix. */
function stripAuthPrefix(pathname: string): string {
  const path = pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  return path.replace(/^\/api\/auth(?=\/|$)/, "") || "/";
}

export function authPath(url: string): string {
  return stripAuthPrefix(new URL(url).pathname);
}

export function isEmailSendingAuthRequest(method: string, pathname: string): boolean {
  if (method.toUpperCase() !== "POST") return false;
  return (EMAIL_SENDING_AUTH_PATHS as readonly string[]).includes(stripAuthPrefix(pathname));
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function clientAddress(headers: Headers): string {
  return forwardedClientIp(headers) ?? "unknown";
}

export async function ipRateLimitKey(headers: Headers): Promise<string> {
  return `auth-email:ip:${await sha256Hex(clientAddress(headers))}`;
}

export async function emailRateLimitKey(email: string): Promise<string> {
  return `auth-email:target:${await sha256Hex(email.trim().toLowerCase())}`;
}

/** Reads `email` from a clone, leaving the request body readable by Better Auth. */
export async function targetEmail(request: Request): Promise<string | null> {
  try {
    const body: unknown = await request.clone().json();
    const email = (body as { email?: unknown } | null)?.email;
    if (typeof email !== "string") return null;
    const normalized = email.trim().toLowerCase();
    return normalized.length > 0 ? normalized : null;
  } catch {
    return null;
  }
}

export function tooManyRequests(retryAfterMs: number): Response {
  const seconds = String(Math.max(1, Math.ceil(retryAfterMs / 1000)));
  return new Response(
    JSON.stringify({ code: "RATE_LIMITED", message: "Too many requests. Try again in a minute." }),
    {
      status: 429,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "retry-after": seconds,
      },
    },
  );
}
