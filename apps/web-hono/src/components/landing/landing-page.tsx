import { I18nProvider, messages, type Locale } from "@invisible-assistant/i18n";
import { LandingNav } from "./nav";
import { Hero } from "./hero";
import { ListenSection } from "./listen-section";
import { UnderstandSection } from "./understand-section";
import { ContextSection } from "./context-section";
import { ScreenSection } from "./screen-section";
import { TogetherSection } from "./together-section";
import { InvisibleSection } from "./invisible-section";
import { PrivacySection } from "./privacy-section";
import { ClosingCta } from "./closing-cta";
import { LandingFooter } from "./landing-footer";

/**
 * The full landing page, all 10 sections from issue #86 in order. Each
 * locale route (routes/index.tsx, routes/en.tsx, routes/es.tsx) renders this
 * with a fixed `locale` — there is no runtime locale detection or switching
 * state to manage, since every locale is prerendered as its own static
 * page and the nav's EN/ES switch is a real link to the other page.
 */
export function LandingPage({ locale, pathname }: { locale: Locale; pathname: string }) {
  return (
    <I18nProvider initialLocale={locale} messagesByLocale={messages}>
      <LandingNav pathname={pathname} />
      <main>
        {/* Background glows recur down the page (issue #86): magenta
           top-left for the hero and the closing area, violet behind
           LISTEN/UNDERSTAND, magenta behind SCREEN/Together — see
           theme.css's `.page-glow` / `.section-glow-*` classes. */}
        <div className="page-glow">
          <Hero />
        </div>
        <div className="section-glow-violet">
          <ListenSection />
          <UnderstandSection />
        </div>
        <ContextSection />
        <div className="section-glow-magenta">
          <ScreenSection />
          <TogetherSection />
        </div>
        <InvisibleSection />
        <PrivacySection />
        <div className="page-glow">
          <ClosingCta />
        </div>
      </main>
      <LandingFooter />
    </I18nProvider>
  );
}
