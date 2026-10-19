/** The web app a development run talks to when nothing is configured (`apps/web-hono`'s dev port). */
export const DEV_WEB_ORIGIN = "http://localhost:3001";

export interface ResolveWebOriginInput {
  /** `MAIN_VITE_WEB_URL`, inlined at build time; empty or missing means "not configured". */
  configured: string | undefined;
  isPackaged: boolean;
}

/**
 * The origin of askyui.app as main sees it, or `null` when this build does not know it. It serves
 * the sign-in page AND the API (`/api/auth/*`, `/api/v1/*` through the web app's proxy, ADR-0055), so
 * it is the only address the account adapter needs.
 *
 * - A configured value must be a plain `http(s)` URL; it is reduced to its origin (no path or
 *   trailing slash). Anything else counts as not configured, so a session token is never sent
 *   somewhere unintended.
 * - Not configured: a development run falls back to `http://localhost:3001`; a packaged build has no
 *   safe guess, so it returns `null` and "Sign in" says so instead of crashing. The release workflow
 *   refuses to build a packaged app without the value.
 */
export function resolveWebOrigin({ configured, isPackaged }: ResolveWebOriginInput): string | null {
  const value = configured?.trim();
  if (value) {
    try {
      const url = new URL(value);
      if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
    } catch {
      // Falls through to "not configured".
    }
  }
  return isPackaged ? null : DEV_WEB_ORIGIN;
}
