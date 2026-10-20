import { describe, expect, it } from "vitest";
import { localeFromPathname, otherLocalePath, pageFromPathname } from "../locale-routing";

describe("localeFromPathname", () => {
  it("resolves locale-prefixed routes", () => {
    expect(localeFromPathname("/en")).toBe("en");
    expect(localeFromPathname("/es/features")).toBe("es");
  });

  it("falls back to the default locale for the unprefixed aliases and other paths", () => {
    expect(localeFromPathname("/")).toBe("en");
    expect(localeFromPathname("/features")).toBe("en");
    expect(localeFromPathname("/auth/login")).toBe("en");
  });
});

describe("pageFromPathname", () => {
  it("recognises Features with or without locale and trailing slash", () => {
    expect(pageFromPathname("/features")).toBe("features");
    expect(pageFromPathname("/es/features/")).toBe("features");
    expect(pageFromPathname("/en")).toBe("home");
    expect(pageFromPathname("/")).toBe("home");
  });
});

describe("otherLocalePath", () => {
  it("switches Home between locales, '/' going to Spanish", () => {
    expect(otherLocalePath("/en")).toBe("/es");
    expect(otherLocalePath("/es")).toBe("/en");
    expect(otherLocalePath("/")).toBe("/es");
  });

  it("keeps the Features page when switching", () => {
    expect(otherLocalePath("/en/features")).toBe("/es/features");
    expect(otherLocalePath("/es/features")).toBe("/en/features");
    expect(otherLocalePath("/features")).toBe("/es/features");
  });

  it("preserves the section fragment", () => {
    expect(otherLocalePath("/en/features", "#models-and-data")).toBe(
      "/es/features#models-and-data",
    );
    expect(otherLocalePath("/es", "use-cases")).toBe("/en#use-cases");
    expect(otherLocalePath("/es", "#")).toBe("/en");
  });
});
