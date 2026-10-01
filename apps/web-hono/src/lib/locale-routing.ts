import { DEFAULT_LOCALE, isLocale, type Locale } from "@invisible-assistant/i18n";

/**
 * Map a landing route pathname to its locale.
 *
 * The site has exactly three routes: "/" (renders the English page),
 * "/en" and "/es". Only the latter two carry a locale segment, so "/" (and
 * anything else that doesn't match a supported locale) falls back to the
 * default locale rather than throwing — this also makes the helper safe to
 * call with a pathname that still has a trailing slash or query string
 * stripped elsewhere.
 */
export function localeFromPathname(pathname: string): Locale {
  const segment = pathname.split("/").filter(Boolean)[0];
  return isLocale(segment) ? segment : DEFAULT_LOCALE;
}

/**
 * The other supported locale's path for a given pathname.
 *
 * Used by the nav's EN/ES switch. It always resolves to a locale-prefixed
 * route ("/en" or "/es"), even from "/", since "/" and "/en" render the same
 * English content and there's no separate "unprefixed" locale to switch
 * back to.
 */
export function otherLocalePath(pathname: string): string {
  const current = localeFromPathname(pathname);
  const other: Locale = current === "en" ? "es" : "en";
  return `/${other}`;
}
