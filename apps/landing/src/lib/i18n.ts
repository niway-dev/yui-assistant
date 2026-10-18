/**
 * The landing's slice of the shared i18n catalog.
 *
 * Imports the catalog's JSON files directly instead of the package root:
 * the root also pulls in `use-intl` and a React provider, which a static
 * site that only reads `messages[locale].landing` has no use for, and which
 * would otherwise be bundled into the one hydrated island. Named imports
 * keep only the `landing` namespace, not the desktop and dashboard strings
 * that share the same JSON files.
 */
import { landing as enLanding } from "@invisible-assistant/i18n/messages/en";
import { landing as esLanding } from "@invisible-assistant/i18n/messages/es";
import type { Locale } from "./locales";

export type LandingMessages = typeof enLanding;

/** `messages[locale].landing`, the shape the shared catalog has. */
export const messages = {
  en: { landing: enLanding },
  es: { landing: esLanding },
} as Record<Locale, { landing: LandingMessages }>;

export { DEFAULT_LOCALE, SUPPORTED_LOCALES, isLocale, type Locale } from "./locales";
