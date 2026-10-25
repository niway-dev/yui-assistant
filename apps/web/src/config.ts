/**
 * The verified public download destination for Yui, or `null` while none
 * exists.
 *
 * It is the `download/latest/` copy of the DMG that release-desktop.yml
 * publishes to the R2 bucket behind `updates.askyui.app` (ADR-0061), so it
 * follows each release without a code change. Verified on desktop 0.3.1
 * (2026-10-22): the DMG matches the `latest-mac.yml` checksum, and the app
 * inside is arm64-only, needs macOS 13 or later, and is a notarized Developer
 * ID build with its ticket stapled. The requirements note in
 * `landing.closing.releaseRequirements` states exactly that; re-check it when
 * the build targets change.
 *
 * Setting this to `null` puts the nav, hero, closing and dashboard CTAs back
 * in the "no verified build" state of
 * docs/specs/2026-10-15-yui-website-implementation-brief.md ("CTA and
 * availability behavior"): no button ever claims a download it cannot deliver.
 */
export const DOWNLOAD_URL: string | null =
  "https://updates.askyui.app/download/latest/yui-arm64.dmg";

/**
 * The oldest macOS the build at `DOWNLOAD_URL` runs on, as verified above. The structured data
 * states it; a test checks that `landing.closing.releaseRequirements` says the same in each locale.
 */
export const MIN_MACOS_VERSION = "13";

/**
 * The site's own public URL, used only for absolute values that SEO requires
 * to be absolute (canonical, hreflang alternates, OG URL). The domain is
 * owner-supplied (2026-10-18); whether the deployed Worker is already served
 * there has not been verified from this repository.
 */
export const SITE_URL = "https://askyui.app";
