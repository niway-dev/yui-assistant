import { describe, expect, it } from "vitest";
import { glassMaterial } from "./glass-material";

describe("glassMaterial", () => {
  /**
   * The two that carry the whole feature. `transparent: false` is what lets
   * the material exist at all — a transparent window has no background for it
   * to replace — and `visualEffectState: "active"` is what keeps it from
   * rendering greyed-out for the entire session, since this overlay never
   * takes focus by design.
   */
  it("macOS: a HUD material that stays active on an unfocused window", () => {
    expect(glassMaterial("darwin")).toEqual({
      transparent: false,
      backgroundColor: "#00000000",
      vibrancy: "hud",
      visualEffectState: "active",
      hasShadow: true,
    });
  });

  it("Windows: acrylic, on the same non-transparent window", () => {
    expect(glassMaterial("win32")).toEqual({
      transparent: false,
      backgroundColor: "#00000000",
      backgroundMaterial: "acrylic",
      hasShadow: true,
    });
  });

  /**
   * Linux has no material to ask for, so it keeps the shape the overlay had
   * before this existed. Asserted rather than left implicit: the failure mode
   * is asking for a material that is not there and losing the transparency
   * that made the tint work, which would leave Linux worse off than doing
   * nothing.
   */
  it("Linux: unchanged — transparent, no OS shadow, no material", () => {
    expect(glassMaterial("linux")).toEqual({ transparent: true, hasShadow: false });
  });

  it("treats any other platform as Linux", () => {
    expect(glassMaterial("freebsd")).toEqual(glassMaterial("linux"));
  });

  /**
   * Every platform answers `transparent`, and no platform leaves it undefined:
   * spreading `{ transparent: undefined }` into the constructor options is not
   * the same as not spreading it, and the difference is a window that renders
   * as an opaque black rectangle over the call.
   */
  it("always states transparent explicitly", () => {
    for (const platform of ["darwin", "win32", "linux"] as const) {
      expect(glassMaterial(platform).transparent).toBeTypeOf("boolean");
    }
  });
});
