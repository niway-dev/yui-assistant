import { DEFAULT_LOCALE, isLocale, type Locale } from "@invisible-assistant/i18n";

/**
 * The public site's pages. Each exists once per locale (`/en`, `/es`,
 * `/en/features`, `/es/features`) plus an unprefixed English alias (`/` and
 * `/features`) whose canonical URL is the `/en` version.
 */
export type SitePage = "home" | "features";

/**
 * Map a public route pathname to its locale.
 *
 * Only paths that start with a supported locale segment carry one; "/",
 * "/features" and anything else (auth, dashboard) fall back to the default
 * locale rather than throwing.
 */
export function localeFromPathname(pathname: string): Locale {
  const segment = pathname.split("/").filter(Boolean)[0];
  return isLocale(segment) ? segment : DEFAULT_LOCALE;
}

/** Which public page a pathname renders, ignoring locale and trailing slash. */
export function pageFromPathname(pathname: string): SitePage {
  const segments = pathname.split("/").filter(Boolean);
  return segments[segments.length - 1] === "features" ? "features" : "home";
}

/** The canonical, locale-prefixed path of a page: `/es`, `/en/features`, … */
export function pagePath(locale: Locale, page: SitePage): string {
  return page === "features" ? `/${locale}/features` : `/${locale}`;
}

/**
 * The same page in the other supported locale, used by the nav's language
 * switch.
 *
 * Page identity is preserved (`/es/features` ↔ `/en/features`, `/features`
 * → `/es/features`), and so is an optional `#fragment`: every section ID is
 * shared by both locales of a page, so the fragment always exists on the
 * destination. The result is always locale-prefixed, since the unprefixed
 * aliases render English and have no separate locale to switch back to.
 */
export function otherLocalePath(pathname: string, hash = ""): string {
  const current = localeFromPathname(pathname);
  const other: Locale = current === "en" ? "es" : "en";
  const fragment = hash && hash !== "#" ? (hash.startsWith("#") ? hash : `#${hash}`) : "";
  return `${pagePath(other, pageFromPathname(pathname))}${fragment}`;
}
