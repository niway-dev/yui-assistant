import { describe, expect, it } from "vitest";
import { SITE_URL } from "@/config";
import { landingHead } from "../seo";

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
    expect(home.meta[0]).toEqual({ title: "Yui — AI help for calls and your screen" });
    expect(features.meta[0]).toEqual({
      title: "Yui features — Calls, answers, screen and context",
    });
  });
});
