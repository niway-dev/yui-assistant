import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { IntlProvider } from "use-intl";
import { TIME_ZONE, type Locale } from "./config";

type Messages = Record<string, unknown>;

/**
 * Two contexts, not one object holding both.
 *
 * React re-renders a context's consumers whenever the provided value fails
 * `Object.is` against the previous one. A single `{ locale, setLocale }`
 * object is a new value on every render that rebuilds it — and it was rebuilt
 * whenever the host handed in a new `onLocaleChange` function, which an inline
 * arrow does on every host render. Every `useLocale()` consumer then
 * re-rendered with the provider, straight past any value-based `memo` on its
 * way down; the desktop's thread found this the hard way.
 *
 * A locale is a string and the setter below has a fixed identity, so each of
 * these only notifies its consumers when the thing they asked for changed.
 */
const LocaleContext = createContext<Locale | null>(null);
const SetLocaleContext = createContext<((locale: Locale) => void) | null>(null);

export interface I18nProviderProps {
  initialLocale: Locale;
  messagesByLocale: Record<Locale, Messages>;
  /** Platform persistence: e.g. write a cookie on web, settings on native. */
  onLocaleChange?: (locale: Locale) => void;
  /**
   * React to locale changes made outside this provider (another tab/window/
   * process). Receives an `apply` that sets state WITHOUT re-persisting (avoids
   * a feedback loop) and returns an unsubscribe.
   *
   * Read once, when the provider mounts. A host that needs a different
   * subscription later remounts the provider with a `key` — the alternative,
   * re-subscribing whenever this prop's identity changes, meant an inline
   * arrow tore the subscription down and set it back up on every host render.
   */
  subscribeExternal?: (apply: (locale: Locale) => void) => () => void;
  children: ReactNode;
}

/**
 * Persistence-agnostic i18n provider. It owns no storage — inject
 * `onLocaleChange` (persist) and optionally `subscribeExternal` (react to
 * out-of-band changes). That single seam lets one provider serve cookie-based
 * web and settings-based native without branching.
 *
 * Neither callback's identity matters to it: the latest `onLocaleChange` is
 * read through a ref at call time, and `subscribeExternal` is read at mount.
 * A host may pass inline arrows and nothing downstream will notice.
 */
export function I18nProvider({
  initialLocale,
  messagesByLocale,
  onLocaleChange,
  subscribeExternal,
  children,
}: I18nProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  // Always the host's latest callback, without that callback's identity
  // becoming part of the setter's.
  const onLocaleChangeRef = useRef(onLocaleChange);
  onLocaleChangeRef.current = onLocaleChange;

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    onLocaleChangeRef.current?.(next);
  }, []);

  const subscribeExternalRef = useRef(subscribeExternal);
  subscribeExternalRef.current = subscribeExternal;

  useEffect(() => {
    const subscribe = subscribeExternalRef.current;
    if (!subscribe) return;
    return subscribe((next) => setLocaleState(next));
  }, []);

  return (
    <LocaleContext.Provider value={locale}>
      <SetLocaleContext.Provider value={setLocale}>
        <IntlProvider locale={locale} messages={messagesByLocale[locale]} timeZone={TIME_ZONE}>
          {children}
        </IntlProvider>
      </SetLocaleContext.Provider>
    </LocaleContext.Provider>
  );
}

export function useLocale(): Locale {
  const locale = useContext(LocaleContext);
  if (!locale) throw new Error("useLocale must be used within <I18nProvider>");
  return locale;
}

export function useSetLocale(): (locale: Locale) => void {
  const setLocale = useContext(SetLocaleContext);
  if (!setLocale) throw new Error("useSetLocale must be used within <I18nProvider>");
  return setLocale;
}
