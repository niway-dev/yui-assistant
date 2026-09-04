import "./app-config";
import en from "../messages/en.json";
import es from "../messages/es.json";
import type { MessageKeys, NestedKeyOf } from "use-intl";
import type { Locale } from "./config";

/** Concrete, JSON-serializable shape of a message catalog (from the en source). */
export type Messages = typeof en;

/**
 * Every valid, literal `t("...")` key across the whole catalog (leaf keys
 * only — a namespace like `"settings"` on its own is excluded, matching what
 * `useTranslations()`'s own `t` accepts). Reused wherever a *data* structure
 * — not a component calling `t()` directly — needs to carry an i18n key as
 * one of its fields (e.g. `ShortcutDefinition.label`, `apps/desktop`), so
 * that field stays exactly as type-checked as a literal `t("...")` call
 * would be, instead of widening to a plain `string`.
 */
export type MessageKey = MessageKeys<Messages, NestedKeyOf<Messages>>;

/** Ready-to-pass bundle for <I18nProvider messagesByLocale={messages}>. */
export const messages = { en, es } as Record<Locale, Messages>;

export { useTranslations, useFormatter, useNow, useTimeZone } from "use-intl";
export { I18nProvider, useLocale, useSetLocale } from "./provider";
export type { I18nProviderProps } from "./provider";
export { SUPPORTED_LOCALES, DEFAULT_LOCALE, TIME_ZONE, isLocale, normalizeLocale } from "./config";
export type { Locale } from "./config";
