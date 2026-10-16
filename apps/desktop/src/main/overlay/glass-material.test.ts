import { describe, expect, it } from "vitest";
import { mainWindowMaterial, overlayWindowMaterial } from "./glass-material";

describe("overlayWindowMaterial", () => {
  it("is a transparent window with no OS material on every platform: the shell is CSS (ADR-0047)", () => {
    for (const platform of ["darwin", "win32", "linux"] as const) {
      const options = overlayWindowMaterial(platform, { shadow: true });
      expect(options.transparent).toBe(true);
      expect(options).not.toHaveProperty("vibrancy");
      expect(options).not.toHaveProperty("backgroundMaterial");
    }
  });

  it("is square on macOS, so each window's CSS decides its own corners", () => {
    expect(overlayWindowMaterial("darwin", { shadow: true })).toMatchObject({
      roundedCorners: false,
    });
    expect(overlayWindowMaterial("win32", { shadow: true })).not.toHaveProperty("roundedCorners");
  });

  it("gives the panel and menus an OS shadow, the docked rail none, and Linux none at all", () => {
    expect(overlayWindowMaterial("darwin", { shadow: true }).hasShadow).toBe(true);
    expect(overlayWindowMaterial("darwin", { shadow: false }).hasShadow).toBe(false);
    expect(overlayWindowMaterial("linux", { shadow: true }).hasShadow).toBe(false);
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
