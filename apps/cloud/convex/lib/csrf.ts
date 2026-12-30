import { jsonError } from "./http";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Matches `packages/infra-auth`'s `DESKTOP_TRUSTED_ORIGIN` and `apps/cloud/convex/auth.ts`. */
export const DESKTOP_TRUSTED_ORIGIN = "yui:/";

export interface CsrfDecision {
  /** Response to return when the request is refused. */
  refusal: Response | null;
  /**
   * True when a state-changing request passed on a signed bearer token alone while its `Origin`
   * was missing or untrusted: the handler must drop the session cookie so an invalid token cannot
   * fall back to cookie authentication.
   */
  stripCookies: boolean;
}

/**
 * Cross-site request forgery guard for the cookie-authenticated `/api/v1/*` routes, matching
 * `apps/api/src/security/csrf.ts`.
 *
 * - Safe methods (GET, HEAD, OPTIONS) pass.
 * - A signed bearer `Authorization` header passes: the desktop app (Origin `yui:/` or none)
 *   authenticates this way, and a page cannot attach it cross-site without a CORS preflight.
 *   Callers pass headers after `withoutUnsignedBearer`, so an unsigned token never qualifies.
 * - An `Origin` header must be one of the trusted origins; anything else (including `null`) fails.
 * - With no `Origin`, `Sec-Fetch-Site: cross-site` is refused; other clients pass.
 */
export function csrfGuard(
  method: string,
  headers: Headers,
  trustedOrigins: readonly string[],
): CsrfDecision {
  if (SAFE_METHODS.has(method.toUpperCase())) return { refusal: null, stripCookies: false };

  const origin = headers.get("origin");
  const originTrusted = origin !== null && trustedOrigins.includes(origin);

  const authorization = headers.get("authorization") ?? "";
  if (/^bearer\s+\S+/i.test(authorization)) {
    return { refusal: null, stripCookies: !originTrusted };
  }

  if (origin !== null) {
    if (originTrusted) return { refusal: null, stripCookies: false };
    return {
      refusal: jsonError(403, "FORBIDDEN_ORIGIN", "Cross-site request refused."),
      stripCookies: false,
    };
  }

  if (headers.get("sec-fetch-site") === "cross-site") {
    return {
      refusal: jsonError(403, "FORBIDDEN_ORIGIN", "Cross-site request refused."),
      stripCookies: false,
    };
  }

  return { refusal: null, stripCookies: false };
}
