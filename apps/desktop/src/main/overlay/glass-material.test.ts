import { describe, expect, it } from "vitest";
import { glassMaterial, mainWindowMaterial, railWindowMaterial } from "./glass-material";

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

describe("mainWindowMaterial", () => {
  /**
   * A softer material than the overlay's `hud`: this is a window you read a
   * page of body text on for minutes, not a bar you glance at.
   */
  it("macOS: under-window, active on an unfocused window, clear background", () => {
    expect(mainWindowMaterial("darwin")).toEqual({
      backgroundColor: "#00000000",
      vibrancy: "under-window",
      visualEffectState: "active",
    });
  });

  it("Windows: acrylic, on the same clear background", () => {
    expect(mainWindowMaterial("win32")).toEqual({
      backgroundColor: "#00000000",
      backgroundMaterial: "acrylic",
    });
  });

  it("Linux: the opaque page the design doc specifies", () => {
    expect(mainWindowMaterial("linux")).toEqual({ backgroundColor: "#0e1013" });
  });

  /**
   * The main window keeps its frame, and a framed window already has the right
   * answer for both. Saying either here would be this function reaching past
   * what it is for — and `transparent: true` on a framed, resizable window is
   * how you get one that cannot be seen at all.
   */
  it("never touches transparency or the window shadow", () => {
    for (const platform of ["darwin", "win32", "linux"] as const) {
      expect(mainWindowMaterial(platform)).not.toHaveProperty("transparent");
      expect(mainWindowMaterial(platform)).not.toHaveProperty("hasShadow");
    }
  });
});

describe("railWindowMaterial", () => {
  it("is a transparent, square window with no material on macOS, so the rail can round only its inner side", () => {
    const options = railWindowMaterial("darwin");
    expect(options).toMatchObject({ transparent: true, roundedCorners: false });
    expect(options).not.toHaveProperty("vibrancy");
  });

  it("keeps the overlay material elsewhere", () => {
    expect(railWindowMaterial("win32")).toEqual(glassMaterial("win32"));
    expect(railWindowMaterial("linux")).toEqual(glassMaterial("linux"));
  });
});
