import { describe, expect, it } from "vitest";
import { usesGhostGlass } from "./capture-visibility";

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
