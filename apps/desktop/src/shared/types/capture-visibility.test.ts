import { describe, expect, it } from "vitest";
import { mainWindowSupportsGlass, usesGhostGlass } from "./capture-visibility";

describe("usesGhostGlass", () => {
  it("is glass only when the app can hide and is hidden", () => {
    expect(usesGhostGlass({ visible: false, canHide: true })).toBe(true);
  });

  it("is solid while visible by choice", () => {
    expect(usesGhostGlass({ visible: true, canHide: true })).toBe(false);
  });

  it("is solid where the app cannot hide, which always reads visible", () => {
    expect(usesGhostGlass({ visible: true, canHide: false })).toBe(false);
    // Not a status main ever reports, but glass must never depend on it.
    expect(usesGhostGlass({ visible: false, canHide: false })).toBe(false);
  });
});

describe("mainWindowSupportsGlass", () => {
  it("is macOS only: a framed transparent window does not work on Windows, and Linux cannot hide", () => {
    expect(mainWindowSupportsGlass("mac")).toBe(true);
    expect(mainWindowSupportsGlass("windows")).toBe(false);
    expect(mainWindowSupportsGlass("linux")).toBe(false);
  });
});
