import { createContext, useContext, type ReactNode } from "react";
import { messages, type Locale, type Messages } from "@invisible-assistant/i18n";

/**
 * The public site's copy: the `landing` namespace of the shared i18n catalog
 * (`packages/i18n/messages/{en,es}.json`), whose EN/ES text comes verbatim
 * from docs/specs/2026-10-15-yui-website-copy.md.
 *
 * The site reads the namespace as a typed object instead of through
 * `useTranslations()`: its few placeholders (`{date}`, `{os}` and
 * `{provider}` in `verifiedApps`) are plain text replaced by the component,
 * not ICU arguments, and the
 * catalogue's shape (four scenarios, six feature categories, eight FAQ
 * entries) is data the components iterate over by key. Reading the typed
 * object keeps every lookup checked by `tsc` against the English source of
 * truth, while the i18n package's parity test keeps Spanish in step.
 */
export type LandingCopy = Messages["landing"];

export function landingCopy(locale: Locale): LandingCopy {
  return messages[locale].landing;
}

interface LandingContextValue {
  locale: Locale;
  copy: LandingCopy;
}

const LandingContext = createContext<LandingContextValue | null>(null);

export function LandingProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <LandingContext.Provider value={{ locale, copy: landingCopy(locale) }}>
      {children}
    </LandingContext.Provider>
  );
}

export function useLanding(): LandingContextValue {
  const value = useContext(LandingContext);
  if (!value) throw new Error("useLanding must be used within <LandingProvider>");
  return value;
}
