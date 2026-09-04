import { describe, expect, it } from "vitest";
import { shouldEnableContentProtection } from "./content-protection-gate";

describe("shouldEnableContentProtection", () => {
  it("is enabled by default in a packaged build, override or not", () => {
    expect(
      shouldEnableContentProtection({
        isPackaged: true,
        env: { OVERLAY_DISABLE_CONTENT_PROTECTION: undefined },
      }),
    ).toBe(true);
  });

  it("is enabled by default in an unpackaged (dev) run when the override is absent", () => {
    expect(
      shouldEnableContentProtection({
        isPackaged: false,
        env: { OVERLAY_DISABLE_CONTENT_PROTECTION: undefined },
      }),
    ).toBe(true);
  });

  it("CANNOT be disabled in a packaged build even if the override env var is set", () => {
    expect(
      shouldEnableContentProtection({
        isPackaged: true,
        env: { OVERLAY_DISABLE_CONTENT_PROTECTION: "1" },
      }),
    ).toBe(true);
  });

  it('is disabled only when both unpackaged AND the override is exactly "1"', () => {
    expect(
      shouldEnableContentProtection({
        isPackaged: false,
        env: { OVERLAY_DISABLE_CONTENT_PROTECTION: "1" },
      }),
    ).toBe(false);
  });

  it('ignores any value of the override other than the literal string "1"', () => {
    expect(
      shouldEnableContentProtection({
        isPackaged: false,
        env: { OVERLAY_DISABLE_CONTENT_PROTECTION: "true" },
      }),
    ).toBe(true);
  });

  it("falls back to the real process.env when none is supplied", () => {
    const original = process.env.OVERLAY_DISABLE_CONTENT_PROTECTION;
    try {
      delete process.env.OVERLAY_DISABLE_CONTENT_PROTECTION;
      expect(shouldEnableContentProtection({ isPackaged: false })).toBe(true);
    } finally {
      if (original === undefined) delete process.env.OVERLAY_DISABLE_CONTENT_PROTECTION;
      else process.env.OVERLAY_DISABLE_CONTENT_PROTECTION = original;
    }
  });
});
