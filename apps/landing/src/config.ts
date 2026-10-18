/**
 * The verified public download destination for Yui, or `null` while none
 * exists.
 *
 * There is no public build yet: the desktop app's updater feed is still the
 * placeholder `https://example.com/updates/` (apps/desktop/electron-builder.yml)
 * and the release workflow only produces internal macOS arm64 artifacts. Per
 * docs/specs/2026-10-15-yui-website-implementation-brief.md ("CTA and
 * availability behavior"), the site therefore runs in its "no verified
 * build" state: every primary CTA says "See how Yui works" and points at the
 * Home use cases, and the closing section says a public download is not
 * available yet. No button ever claims a download it cannot deliver.
 *
 * Set this to the verified release URL (and re-check the requirements note
 * in `landing.closing.releaseRequirements` against that artifact) to switch
 * the nav, hero and closing CTAs to the release state on both pages at once.
 */
export const DOWNLOAD_URL: string | null = null;

/**
 * The site's own public URL, used only for absolute values that SEO requires
 * to be absolute (canonical, hreflang alternates, OG URL). `askyui.app` is the
 * owner's domain (ADR-0052); the owner attaches it in Cloudflare on deploy.
 */
export const SITE_URL = "https://askyui.app";

/**
 * The account app (`apps/web-hono`), served at its own host (ADR-0052). Every
 * account link on the landing points here; the landing never reads a session.
 * Override at build time with `PUBLIC_DASHBOARD_URL` (for a preview deploy).
 */
export const DASHBOARD_URL: string =
  import.meta.env?.PUBLIC_DASHBOARD_URL ?? "https://dashboard.askyui.app";
