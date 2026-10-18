import type { ReactNode } from "react";
import type { Locale } from "@/lib/i18n";
import { Download, Menu, X } from "lucide-react";
import { otherLocalePath, type SitePage } from "@/lib/locale-routing";
import { LandingProvider, useLanding } from "./copy";
import {
  ACCOUNT_SIGN_IN_HREF,
  ACCOUNT_SIGN_UP_HREF,
  SECTION,
  featuresHref,
  homeHref,
  primaryAction,
} from "./site-links";
import { YuiMascot } from "./yui-mascot";

/**
 * Shared frame of both public pages: backdrop, skip link, navigation (G0),
 * `<main id="main-content">` and footer (G1). Each locale route renders a
 * page inside this with a fixed `locale`; there is no runtime locale state,
 * since every locale/page pair is its own prerendered document.
 *
 * Rendered at build time with no `client:*` directive, so this file ships no
 * JavaScript. The two bits of behaviour it used to own (the mobile menu
 * toggle and the language switch carrying the URL hash) live in
 * `src/scripts/site-nav.ts`, which finds them by `data-` attributes.
 */
export function SiteShell({
  locale,
  page,
  pathname,
  children,
}: {
  locale: Locale;
  page: SitePage;
  pathname: string;
  children: ReactNode;
}) {
  return (
    <LandingProvider locale={locale}>
      <div className="y-site">
        <div className="y-backdrop" aria-hidden="true" />
        <div className="y-glow" aria-hidden="true" />
        <div className="y-dots" aria-hidden="true" />
        <SkipLink />
        <div className="y-container">
          <SiteNav page={page} pathname={pathname} />
          <main id={SECTION.main} tabIndex={-1} className="y-main">
            {children}
          </main>
          <SiteFooter />
        </div>
      </div>
    </LandingProvider>
  );
}

function SkipLink() {
  const { copy } = useLanding();
  return (
    <a className="y-skip-link" href={`#${SECTION.main}`}>
      {copy.nav.skip}
    </a>
  );
}

function LocaleSwitch({ pathname }: { pathname: string }) {
  const { locale, copy } = useLanding();
  const otherLocale = locale === "en" ? "es" : "en";

  // The prerendered href already preserves the page; on click,
  // `site-nav.ts` also carries the section the visitor is reading (every
  // section ID exists in both locales of a page).
  return (
    <a
      className="y-locale"
      href={otherLocalePath(pathname)}
      hrefLang={otherLocale}
      lang={otherLocale}
      aria-label={copy.nav.localeLabel}
      data-locale-switch
    >
      {copy.nav.localeShort}
    </a>
  );
}

function SiteNav({ page, pathname }: { page: SitePage; pathname: string }) {
  const { locale, copy } = useLanding();
  const menuId = "site-menu";
  const action = primaryAction(locale, copy);

  const links = [
    { href: homeHref(locale), label: copy.nav.home, current: page === "home" },
    { href: homeHref(locale, SECTION.useCases), label: copy.nav.useCases, current: false },
    { href: featuresHref(locale), label: copy.nav.features, current: page === "features" },
    {
      href: featuresHref(locale, SECTION.modelsAndData),
      label: copy.nav.yourData,
      current: false,
    },
  ];

  return (
    <header className="y-nav">
      <a className="y-brand" href={homeHref(locale)} aria-label={copy.nav.brandLabel}>
        <YuiMascot size={24} />
        <span aria-hidden="true">{copy.nav.brand}</span>
      </a>

      <nav className="y-nav-links y-glass" aria-label={copy.nav.primaryLabel}>
        {links.map((link) => (
          <a
            key={link.href}
            className="y-nav-link"
            href={link.href}
            aria-current={link.current ? "page" : undefined}
          >
            {link.label}
          </a>
        ))}
      </nav>

      <div className="y-nav-actions">
        <LocaleSwitch pathname={pathname} />
        <a className="y-nav-link y-nav-account" href={ACCOUNT_SIGN_IN_HREF}>
          {copy.nav.signIn}
        </a>
        <a className="y-btn y-btn--outline y-btn--sm y-nav-account" href={ACCOUNT_SIGN_UP_HREF}>
          {copy.nav.createAccount}
        </a>
        <a className="y-btn y-btn--primary y-btn--sm" href={action.href}>
          {action.isDownload ? <Download size={15} strokeWidth={1.75} aria-hidden="true" /> : null}
          {action.label}
        </a>
        <button
          type="button"
          className="y-menu-button y-glass"
          aria-expanded="false"
          aria-controls={menuId}
          aria-label={copy.nav.menuOpen}
          data-menu-toggle
          data-label-open={copy.nav.menuOpen}
          data-label-close={copy.nav.menuClose}
        >
          <Menu className="y-menu-icon-open" size={18} strokeWidth={1.75} aria-hidden="true" />
          <X className="y-menu-icon-close" size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      <nav
        id={menuId}
        className="y-menu-panel y-glass"
        aria-label={copy.nav.primaryLabel}
        hidden
        data-menu-panel
      >
        {links.map((link) => (
          <a key={link.href} href={link.href} aria-current={link.current ? "page" : undefined}>
            {link.label}
          </a>
        ))}
        <a href={ACCOUNT_SIGN_IN_HREF}>{copy.nav.signIn}</a>
        <a href={ACCOUNT_SIGN_UP_HREF}>{copy.nav.createAccount}</a>
      </nav>
    </header>
  );
}

function SiteFooter() {
  const { locale, copy } = useLanding();
  return (
    <footer className="y-footer">
      <div className="y-footer-top">
        <div className="y-footer-id">
          <a className="y-footer-brand" href={homeHref(locale)} aria-label={copy.nav.brandLabel}>
            <YuiMascot size={20} />
            <span aria-hidden="true">{copy.footer.brand}</span>
          </a>
          <span>{copy.footer.descriptor}</span>
        </div>
        <nav aria-label={copy.footer.label}>
          <a href={homeHref(locale)}>{copy.footer.home}</a>
          <a href={featuresHref(locale)}>{copy.footer.features}</a>
          <a href={featuresHref(locale, SECTION.modelsAndData)}>{copy.footer.data}</a>
        </nav>
      </div>
      <p className="y-footer-copy">{copy.footer.copyright}</p>
    </footer>
  );
}
