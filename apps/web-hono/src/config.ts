/**
 * Every "Download" button on the landing site points here.
 *
 * There is no signed public build yet (see the issue #86 checklist item:
 * `publish.url` in the desktop app's updater config is still the
 * placeholder `https://example.com/updates/`). Until a real release exists,
 * this points at the closing CTA section's own anchor (`id="download"`), so
 * the button is a real, working link instead of a dead one.
 *
 * When a signed build ships, change this one constant to the real download
 * URL (a release asset, or an updater-aware redirect) — every nav, hero and
 * closing CTA button reads from here, so nothing else needs to change.
 */
export const DOWNLOAD_URL = "#download";

/**
 * The site's own public URL, used only for absolute values that the spec
 * (SEO: OG tags, hreflang alternates) requires to be absolute — relative
 * URLs are not valid there. This site has not shipped to a real domain yet
 * (see docs/progress.md), so this is a placeholder; replace it with the real
 * domain before the first deploy, alongside DOWNLOAD_URL above.
 */
export const SITE_URL = "https://yui.example.com";
