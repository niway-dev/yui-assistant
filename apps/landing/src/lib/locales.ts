/**
 * Locale constants only, with no message catalog: `site-nav.ts` (the script
 * every page loads) imports these through `locale-routing.ts`, and must not
 * pull the copy into the page's JavaScript.
 */
export type Locale = "en" | "es";

export const SUPPORTED_LOCALES: readonly Locale[] = ["en", "es"];
export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "es";
}
