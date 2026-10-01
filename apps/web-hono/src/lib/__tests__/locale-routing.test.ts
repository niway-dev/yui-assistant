import { describe, expect, it } from "vitest";
import { localeFromPathname, otherLocalePath } from "../locale-routing";

describe("localeFromPathname", () => {
  it("resolves the English route", () => {
    expect(localeFromPathname("/en")).toBe("en");
  });

  it("resolves the Spanish route", () => {
    expect(localeFromPathname("/es")).toBe("es");
  });

  it("falls back to the default locale for the root path", () => {
    expect(localeFromPathname("/")).toBe("en");
  });

  it("falls back to the default locale for an unknown path", () => {
    expect(localeFromPathname("/privacy")).toBe("en");
  });

  it("ignores anything after the locale segment", () => {
    expect(localeFromPathname("/es/some/nested/path")).toBe("es");
  });
});

describe("otherLocalePath", () => {
  it("switches from English to Spanish", () => {
    expect(otherLocalePath("/en")).toBe("/es");
  });

  it("switches from Spanish to English", () => {
    expect(otherLocalePath("/es")).toBe("/en");
  });

  it("switches the root path to Spanish, since '/' renders English", () => {
    expect(otherLocalePath("/")).toBe("/es");
  });
});
