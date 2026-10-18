import { createContext, useContext, type ReactNode } from "react";
import { messages, type Locale, type LandingMessages } from "@/lib/i18n";

/**
 * The public site's copy: the `landing` namespace of the shared i18n catalog
 * (`packages/i18n/messages/{en,es}.json`), whose EN/ES text comes verbatim
 * from docs/specs/2026-10-15-yui-website-copy.md.
 *
 * The site reads the namespace as a typed object instead of through
 * `useTranslations()`: none of its strings uses ICU arguments, and the
 * catalogue's shape (four scenarios, six feature categories, eight FAQ
 * entries) is data the components iterate over by key. Reading the typed
 * object keeps every lookup checked by `tsc` against the English source of
 * truth, while the i18n package's parity test keeps Spanish in step.
 */
export type LandingCopy = LandingMessages;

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

/**
 * Give a section its own copy context.
 *
 * Astro renders each React component it finds in a `.astro` page as a
 * separate tree, so a context set by `SiteShell` does not reach sections
 * passed to it as children (and never reaches a hydrated island). Every
 * section the Astro pages place directly therefore takes a `locale` prop and
 * provides its own `LandingProvider`.
 */
export function withLocale<P extends object>(Section: (props: P) => ReactNode) {
  return function Localized({ locale, ...props }: P & { locale: Locale }) {
    return (
      <LandingProvider locale={locale}>
        <Section {...(props as unknown as P)} />
      </LandingProvider>
    );
  };
}
