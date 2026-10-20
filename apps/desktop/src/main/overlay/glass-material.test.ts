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

describe("mainWindowMaterial (ADR-0065: a transparent window on macOS, no OS material)", () => {
  it("is a transparent window with a transparent background on macOS when the app can hide", () => {
    expect(mainWindowMaterial("darwin", { canHide: true })).toEqual({
      transparent: true,
      backgroundColor: "#00000000",
    });
  });

  it("is solid on Windows: Electron's transparent needs a frameless window there", () => {
    expect(mainWindowMaterial("win32", { canHide: true })).toEqual({ backgroundColor: "#121318" });
  });

  it("is solid where the app cannot hide: Linux, or the dev control build", () => {
    expect(mainWindowMaterial("linux", { canHide: false })).toEqual({ backgroundColor: "#121318" });
    expect(mainWindowMaterial("darwin", { canHide: false })).toEqual({
      backgroundColor: "#121318",
    });
  });

  it("never carries an OS material, and never touches the shadow", () => {
    for (const platform of ["darwin", "win32", "linux"] as const) {
      for (const canHide of [true, false]) {
        const options = mainWindowMaterial(platform, { canHide });
        expect(options).not.toHaveProperty("vibrancy");
        expect(options).not.toHaveProperty("backgroundMaterial");
        expect(options).not.toHaveProperty("hasShadow");
      }
    }
  });
});
