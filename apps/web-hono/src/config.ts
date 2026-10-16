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
 * to be absolute (canonical, hreflang alternates, OG URL). This site has not
 * shipped to a real domain yet (see docs/progress.md), so this is a
 * placeholder; replace it only with an owner-supplied or verified domain.
 */
export const SITE_URL = "https://yui.example.com";
