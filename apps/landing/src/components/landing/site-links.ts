import type { Locale } from "@/lib/i18n";
import { DASHBOARD_URL, DOWNLOAD_URL } from "@/config";
import { pagePath } from "@/lib/locale-routing";
import type { LandingCopy } from "./copy";

/** `HOME` in the copy document: `/en` or `/es`, plus an optional section. */
export function homeHref(locale: Locale, section?: string): string {
  return section ? `${pagePath(locale, "home")}#${section}` : pagePath(locale, "home");
}

/** `FEATURES` in the copy document: `/en/features` or `/es/features`. */
export function featuresHref(locale: Locale, section?: string): string {
  return section ? `${pagePath(locale, "features")}#${section}` : pagePath(locale, "features");
}

/**
 * Account links go to the dashboard host (ADR-0052). "Sign in" opens the
 * login page, "Get started" opens it in sign-up mode (`?mode=signup`).
 */
export const ACCOUNT_SIGN_IN_HREF = `${DASHBOARD_URL}/login`;
export const ACCOUNT_SIGN_UP_HREF = `${DASHBOARD_URL}/login?mode=signup`;

/** Section IDs shared by both locales (copy document, "Section IDs"). */
export const SECTION = {
  main: "main-content",
  useCases: "use-cases",
  coreFeatures: "core-features",
  howItWorks: "how-it-works",
  yourData: "your-data",
  getYui: "get-yui",
  featureIndex: "feature-index",
  conversation: "conversation",
  answers: "answers",
  screen: "screen",
  preparation: "preparation",
  desktop: "desktop",
  modelsAndData: "models-and-data",
  questions: "questions",
} as const;

/** Whether a verified public build exists (see `DOWNLOAD_URL`'s comment). */
export const HAS_VERIFIED_DOWNLOAD = DOWNLOAD_URL !== null;

/**
 * The one site-wide primary action used by the nav and the Home hero
 * (copy document, "Shared destinations and CTA states"): a real download
 * when a verified build exists, otherwise "See how Yui works" pointing at
 * the Home use-case selector. Never a download label on a scroll anchor.
 */
export function primaryAction(
  locale: Locale,
  copy: LandingCopy,
): { label: string; href: string; isDownload: boolean } {
  if (DOWNLOAD_URL !== null) {
    return { label: copy.cta.download, href: DOWNLOAD_URL, isDownload: true };
  }
  return { label: copy.cta.primary, href: homeHref(locale, SECTION.useCases), isDownload: false };
}
