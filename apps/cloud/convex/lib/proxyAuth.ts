/**
 * Authenticates the `apps/web` Worker's proxy channel.
 *
 * `apps/web` stays the public origin (`askyui.app`) and forwards `/api/auth/*` and `/api/v1/*`
 * to this Convex deployment with two headers:
 *
 * - `X-Yui-Proxy-Secret`: the shared `PROXY_SECRET`, compared in constant time so a direct
 *   request to `*.convex.site` cannot bypass the Worker and its security headers.
 * - `X-Yui-Client-IP`: Cloudflare's `cf-connecting-ip`, captured by the Worker. Convex's own
 *   egress address would otherwise collapse every user into one rate-limit bucket, and
 *   `x-forwarded-for` is caller-controlled so it is never trusted here.
 */
export const PROXY_SECRET_HEADER = "x-yui-proxy-secret";
export const TRUSTED_CLIENT_IP_HEADER = "x-yui-client-ip";

/** Compares two strings without leaking their contents or length through timing. */
async function timingSafeEqual(first: string, second: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [firstDigest, secondDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(first)),
    crypto.subtle.digest("SHA-256", encoder.encode(second)),
  ]);
  const a = new Uint8Array(firstDigest);
  const b = new Uint8Array(secondDigest);
  let difference = 0;
  for (let index = 0; index < a.length; index++) {
    difference |= a[index]! ^ b[index]!;
  }
  return difference === 0;
}

export async function verifyProxySecret(
  headers: Headers,
  expectedSecret: string,
): Promise<boolean> {
  const provided = headers.get(PROXY_SECRET_HEADER);
  if (provided === null || provided === "" || expectedSecret === "") return false;
  return timingSafeEqual(provided, expectedSecret);
}

/**
 * The client IP forwarded by the trusted Worker, or null when it did not send one. Callers pool
 * a missing address into one fail-closed bucket instead of inventing a fresh key.
 */
export function forwardedClientIp(headers: Headers): string | null {
  const raw = headers.get(TRUSTED_CLIENT_IP_HEADER);
  const first = raw?.split(",")[0]?.trim();
  return first ? first : null;
}
