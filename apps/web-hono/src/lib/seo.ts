import { messages, type Locale } from "@invisible-assistant/i18n";
import { SITE_URL } from "@/config";
import { pagePath, type SitePage } from "@/lib/locale-routing";

/**
 * Per-route `head()` meta for a public page in one locale: title,
 * description, OG tags, the canonical URL and reciprocal en/es hreflang
 * alternates for that same page (x-default points at the English page, as
 * the unprefixed `/` and `/features` aliases do).
 *
 * Reads the catalog's `landing.meta` / `landing.featuresMeta` directly
 * rather than through a hook, since route `head()` functions run outside a
 * React render.
 */
export function landingHead(locale: Locale, page: SitePage) {
  const copy = messages[locale].landing;
  const { title, description } = page === "features" ? copy.featuresMeta : copy.meta;
  const canonicalUrl = `${SITE_URL}${pagePath(locale, page)}`;

  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: canonicalUrl },
      { property: "og:locale", content: locale === "es" ? "es_PE" : "en_US" },
    ],
    links: [
      { rel: "canonical", href: canonicalUrl },
      { rel: "alternate", hreflang: "en", href: `${SITE_URL}${pagePath("en", page)}` },
      { rel: "alternate", hreflang: "es", href: `${SITE_URL}${pagePath("es", page)}` },
      { rel: "alternate", hreflang: "x-default", href: `${SITE_URL}${pagePath("en", page)}` },
    ],
  };
}
