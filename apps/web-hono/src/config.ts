/**
 * The two public hosts of the Yui web product (ADR-0052).
 *
 * `apps/web-hono` is the account app served at `DASHBOARD_URL`. The marketing
 * site (`apps/landing`) is served at `LANDING_URL`. This app only links to the
 * landing; it never renders it.
 *
 * Both default to the production hosts and can be overridden at build time
 * through `VITE_DASHBOARD_URL` / `VITE_LANDING_URL` in `.env` (for local
 * development, previews, or another domain). Trailing slashes are stripped so
 * callers can append a path.
 */
const stripTrailingSlash = (url: string): string => url.replace(/\/+$/, "");

const fromEnv = (value: string | undefined, fallback: string): string =>
  stripTrailingSlash(value && value.trim() ? value.trim() : fallback);

export const DASHBOARD_URL = fromEnv(
  import.meta.env.VITE_DASHBOARD_URL as string | undefined,
  "https://dashboard.askyui.app",
);

export const LANDING_URL = fromEnv(
  import.meta.env.VITE_LANDING_URL as string | undefined,
  "https://askyui.app",
);

/** Where the "Download" link in the dashboard header goes: the landing's get-Yui section. */
export const DOWNLOAD_HREF = `${LANDING_URL}/#get-yui`;
