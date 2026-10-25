import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { MIN_MACOS_VERSION, SITE_URL } from "@/config";
import { landingHead, ogCardCopy } from "../seo";

const linkHref = (head: ReturnType<typeof landingHead>, rel: string, hreflang?: string) =>
  head.links.find((l) => l.rel === rel && (hreflang === undefined || l.hreflang === hreflang))
    ?.href;

describe("landingHead", () => {
  it("gives Features its own canonical and reciprocal alternates", () => {
    const head = landingHead("es", "features");

    expect(linkHref(head, "canonical")).toBe(`${SITE_URL}/es/features`);
    expect(linkHref(head, "alternate", "en")).toBe(`${SITE_URL}/en/features`);
    expect(linkHref(head, "alternate", "es")).toBe(`${SITE_URL}/es/features`);
    expect(linkHref(head, "alternate", "x-default")).toBe(`${SITE_URL}/en/features`);
    expect(head.meta).toContainEqual({ property: "og:url", content: `${SITE_URL}/es/features` });
  });

  it("uses page-specific titles", () => {
    const home = landingHead("en", "home");
    const features = landingHead("en", "features");

    expect(linkHref(home, "canonical")).toBe(`${SITE_URL}/en`);
    expect(home.meta[0]).toEqual({ title: "Ask Yui — AI help in the moment" });
    expect(features.meta[0]).toEqual({
      title: "Yui features — Calls, answers, screen and context",
    });
  });
});

describe("social previews", () => {
  it("points Open Graph and X at the locale's own 1200×630 card", () => {
    const head = landingHead("es", "features");

    expect(head.meta).toContainEqual({
      property: "og:image",
      content: `${SITE_URL}/og/home-es.png`,
    });
    expect(head.meta).toContainEqual({ property: "og:image:width", content: "1200" });
    expect(head.meta).toContainEqual({ property: "og:image:height", content: "630" });
    expect(head.meta).toContainEqual({ name: "twitter:card", content: "summary_large_image" });
    expect(head.meta).toContainEqual({
      name: "twitter:image",
      content: `${SITE_URL}/og/home-es.png`,
    });
  });

  it("has cards rendered from the current hero copy (else run `bun run og:render`)", () => {
    // Vitest runs from apps/web; jsdom gives `import.meta.url` a non-file scheme.
    const manifest = join(process.cwd(), "scripts", "og-cards.rendered.json");
    const rendered = JSON.parse(readFileSync(manifest, "utf8"));

    expect(rendered).toEqual({ en: ogCardCopy("en"), es: ogCardCopy("es") });
  });

  it("puts structured data on Home only", () => {
    const hasLdJson = (page: "home" | "features") =>
      landingHead("en", page).meta.some((m) => "script:ld+json" in m);

    expect(hasLdJson("home")).toBe(true);
    expect(hasLdJson("features")).toBe(false);
  });
});

describe("structured data claims", () => {
  const software = (locale: "en" | "es") => {
    const entry = landingHead(locale, "home").meta.find((m) => "script:ld+json" in m);
    const graph = (entry as { "script:ld+json": { "@graph": Record<string, unknown>[] } })[
      "script:ld+json"
    ]["@graph"];
    return graph.find((node) => node["@type"] === "SoftwareApplication")!;
  };

  it.each(["en", "es"] as const)("states the macOS version the %s page states", (locale) => {
    expect(software(locale).operatingSystem).toBe(`macOS ${MIN_MACOS_VERSION} or later`);
    expect(messages[locale].landing.closing.releaseRequirements).toContain(
      `macOS ${MIN_MACOS_VERSION}`,
    );
  });

  it.each(["en", "es"] as const)("offers it free only while the %s page says free", (locale) => {
    const { hero, pricing } = messages[locale].landing;

    expect(software(locale).offers).toEqual({ "@type": "Offer", price: "0", priceCurrency: "USD" });
    expect(hero.note).toContain(pricing.free);
  });
});
