import type { MiddlewareHandler } from "hono";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Cross-site request forgery guard for the cookie-authenticated `/api/v1/*` routes.
 *
 * The session cookie is `SameSite=None` (the browser sends it on cross-site requests), so a
 * third-party page could auto-submit a form to a state-changing route. A browser always attaches
 * `Origin` to a cross-site POST, and a page cannot forge it, so the check is:
 *
 * - Safe methods (GET, HEAD, OPTIONS) pass: they must not change state.
 * - A bearer `Authorization` header passes: a page cannot attach it cross-site without a CORS
 *   preflight, and the desktop app (Origin `yui:/` or none) authenticates this way.
 * - An `Origin` header must be one of the trusted origins; anything else (including `null`) is 403.
 * - With no `Origin`, a browser that says `Sec-Fetch-Site: cross-site` is refused; other
 *   clients (curl, server-to-server) are not a CSRF vector and pass.
 */
export function csrfGuard(getTrustedOrigins: () => readonly string[]): MiddlewareHandler {
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method)) return next();

    const authorization = c.req.header("authorization") ?? "";
    if (/^bearer\s+\S+/i.test(authorization)) return next();

    const origin = c.req.header("origin");
    if (origin !== undefined) {
      if (getTrustedOrigins().includes(origin)) return next();
      return c.json({ code: "FORBIDDEN_ORIGIN", message: "Cross-site request refused." }, 403);
    }

    if (c.req.header("sec-fetch-site") === "cross-site") {
      return c.json({ code: "FORBIDDEN_ORIGIN", message: "Cross-site request refused." }, 403);
    }

    return next();
  };
}
