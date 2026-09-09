import { useCallback, type ReactNode } from "react";
import { I18nProvider, messages, type Locale } from "@invisible-assistant/i18n";
import { useSettings } from "./settings-context";

/**
 * `I18nProvider` owns no storage by design — it takes `onLocaleChange` to persist
 * and `subscribeExternal` to react to changes made elsewhere. Here both are wired
 * to the main process, which is what keeps the tray menu and the UI in the same
 * language.
 *
 * Both callbacks are memoised. The provider no longer depends on their
 * identity — it reads the latest `onLocaleChange` through a ref and subscribes
 * once at mount — but a host handing in a fresh arrow on every render is still
 * the shape that made every `useLocale()` consumer re-render with this
 * component, and hygiene at the seam costs nothing. `setLocale` is itself
 * stable (`settings-context.tsx`), so the persist callback is created once.
 */
export function I18nRoot({ children }: { children: ReactNode }) {
  const { settings, setLocale } = useSettings();

  const onLocaleChange = useCallback((locale: Locale) => void setLocale(locale), [setLocale]);
  const subscribeExternal = useCallback(
    (apply: (locale: Locale) => void) =>
      window.api.settings.onChanged((next) => apply(next.locale)),
    [],
  );

  return (
    <I18nProvider
      initialLocale={settings.locale}
      messagesByLocale={messages}
      onLocaleChange={onLocaleChange}
      subscribeExternal={subscribeExternal}
    >
      {children}
    </I18nProvider>
  );
}
