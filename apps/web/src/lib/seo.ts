import { messages, type Locale } from "@invisible-assistant/i18n";
import { DOWNLOAD_URL, MIN_MACOS_VERSION, SITE_URL } from "@/config";
import { pagePath, type SitePage } from "@/lib/locale-routing";

const OG_LOCALE: Record<Locale, string> = { en: "en_US", es: "es_PE" };

/**
 * The social preview card for a locale: a 1200×630 PNG in `public/og/`, rendered from the hero
 * copy by `scripts/render-og-images.ts`. Both pages of a locale share it.
 */
export function ogImageUrl(locale: Locale) {
  return `${SITE_URL}/og/home-${locale}.png`;
}

/**
 * The hero copy printed on a locale's preview card, and the copy its alt text describes.
 * `scripts/render-og-images.ts` renders the PNG from it.
 */
export function ogCardCopy(locale: Locale) {
  const { eyebrow, headlineLead, headlineAccent, note } = messages[locale].landing.hero;
  return { eyebrow, headlineLead, headlineAccent, note };
}

/**
 * Per-route `head()` meta for a public page in one locale: title,
 * description, Open Graph and X card tags with the locale's preview image,
 * the canonical URL and reciprocal en/es hreflang alternates for that same
 * page (x-default points at the English page, as the unprefixed `/` and
 * `/features` aliases do). Home also carries the WebSite and
 * SoftwareApplication structured data search engines read.
 *
 * Reads the catalog's `landing.meta` / `landing.featuresMeta` directly
 * rather than through a hook, since route `head()` functions run outside a
 * React render.
 */
export function landingHead(locale: Locale, page: SitePage) {
  const copy = messages[locale].landing;
  const { title, description } = page === "features" ? copy.featuresMeta : copy.meta;
  const canonicalUrl = `${SITE_URL}${pagePath(locale, page)}`;
  const image = ogImageUrl(locale);
  const card = ogCardCopy(locale);
  const imageAlt = `Ask Yui: ${card.headlineLead} ${card.headlineAccent}`;
  const otherLocale: Locale = locale === "es" ? "en" : "es";

  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:site_name", content: "Ask Yui" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: canonicalUrl },
      { property: "og:locale", content: OG_LOCALE[locale] },
      { property: "og:locale:alternate", content: OG_LOCALE[otherLocale] },
      { property: "og:image", content: image },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: imageAlt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: image },
      { name: "twitter:image:alt", content: imageAlt },
      ...(page === "home" ? [{ "script:ld+json": homeStructuredData(locale, description) }] : []),
    ],
    links: [
      { rel: "canonical", href: canonicalUrl },
      { rel: "alternate", hreflang: "en", href: `${SITE_URL}${pagePath("en", page)}` },
      { rel: "alternate", hreflang: "es", href: `${SITE_URL}${pagePath("es", page)}` },
      { rel: "alternate", hreflang: "x-default", href: `${SITE_URL}${pagePath("en", page)}` },
    ],
  };
}

/**
 * WebSite gives search results the site name; SoftwareApplication states only what the page
 * itself states: a Mac app (`MIN_MACOS_VERSION`), free during early access. Tests tie both claims
 * to the catalog copy, so a change to the requirements or the price fails until this follows.
 */
function homeStructuredData(locale: Locale, description: string) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", name: "Ask Yui", alternateName: "Yui", url: SITE_URL },
      {
        "@type": "SoftwareApplication",
        name: "Yui",
        description,
        url: `${SITE_URL}${pagePath(locale, "home")}`,
        image: ogImageUrl(locale),
        inLanguage: locale,
        applicationCategory: "BusinessApplication",
        operatingSystem: `macOS ${MIN_MACOS_VERSION} or later`,
        ...(DOWNLOAD_URL ? { downloadUrl: DOWNLOAD_URL } : {}),
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      },
    ],
  };
}
