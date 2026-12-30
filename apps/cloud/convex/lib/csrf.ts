import { jsonError } from "./http";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Matches `packages/infra-auth`'s `DESKTOP_TRUSTED_ORIGIN` and `apps/cloud/convex/auth.ts`. */
export const DESKTOP_TRUSTED_ORIGIN = "yui:/";

/**
 * Cross-site request forgery guard for the cookie-authenticated `/api/v1/*` routes, matching
 * `apps/api/src/security/csrf.ts`.
 *
 * - Safe methods (GET, HEAD, OPTIONS) pass.
 * - A bearer `Authorization` header passes: the desktop app (Origin `yui:/` or none)
 *   authenticates this way, and a page cannot attach it cross-site without a CORS preflight.
 * - An `Origin` header must be one of the trusted origins; anything else (including `null`) fails.
 * - With no `Origin`, `Sec-Fetch-Site: cross-site` is refused; other clients pass.
 */
export function csrfRefusal(request: Request, trustedOrigins: readonly string[]): Response | null {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return null;

  const authorization = request.headers.get("authorization") ?? "";
  if (/^bearer\s+\S+/i.test(authorization)) return null;

  const origin = request.headers.get("origin");
  if (origin !== null) {
    if (trustedOrigins.includes(origin)) return null;
    return jsonError(403, "FORBIDDEN_ORIGIN", "Cross-site request refused.");
  }

  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return jsonError(403, "FORBIDDEN_ORIGIN", "Cross-site request refused.");
  }

  return null;
}
