import { describe, expect, it } from "vitest";
import { canHideFromCapture } from "./capture-visibility";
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

/**
 * The gate feeds the share indicator's truthfulness (ADR-0066): the dev
 * control build must report it cannot hide, so the indicator says "Visible"
 * in it instead of a "Hidden" the windows do not honour.
 */
describe("the gate as the share indicator sees it", () => {
  it("a packaged build on macOS can hide", () => {
    const buildCanProtect = shouldEnableContentProtection({
      isPackaged: true,
      env: { OVERLAY_DISABLE_CONTENT_PROTECTION: "1" },
    });
    expect(canHideFromCapture({ buildCanProtect, platform: "darwin", osRelease: "25.6.0" })).toBe(
      true,
    );
  });

  it("the dev control build cannot hide, so the indicator must say visible", () => {
    const buildCanProtect = shouldEnableContentProtection({
      isPackaged: false,
      env: { OVERLAY_DISABLE_CONTENT_PROTECTION: "1" },
    });
    expect(canHideFromCapture({ buildCanProtect, platform: "darwin", osRelease: "25.6.0" })).toBe(
      false,
    );
  });
});
