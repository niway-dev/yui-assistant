import { messages, type Locale } from "@invisible-assistant/i18n";
import { SITE_URL } from "@/config";

/**
 * Per-route `head()` meta for a locale landing page: title, description, OG
 * tags and the en/es hreflang alternates (including x-default, pointing at
 * the English page the same way "/" does). Reads straight from the i18n
 * catalog's `landing.meta` namespace rather than a hook, since route `head()`
 * functions run outside a React render.
 */
export function landingHead(locale: Locale, canonicalPath: "/en" | "/es") {
  const { title, description } = messages[locale].landing.meta;
  const canonicalUrl = `${SITE_URL}${canonicalPath}`;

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
      { rel: "alternate", hreflang: "en", href: `${SITE_URL}/en` },
      { rel: "alternate", hreflang: "es", href: `${SITE_URL}/es` },
      { rel: "alternate", hreflang: "x-default", href: `${SITE_URL}/en` },
    ],
  };
}
