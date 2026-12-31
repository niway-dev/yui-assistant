import { describe, expect, it, vi } from "vitest";
import {
  mainWindowMaterial,
  mainWindowMaterialCalls,
  applyCaptureHiddenShadow,
  overlayWindowMaterial,
  overlayWindowType,
  showFocusableOverlay,
} from "./glass-material";

describe("applyCaptureHiddenShadow", () => {
  /** macOS captures a protected window's shadow around the excluded pixels (ADR-0066 amendment 2026-11-05). */
  it("drops the OS shadow while hidden from capture and restores it when visible", () => {
    const target = { setHasShadow: vi.fn() };
    applyCaptureHiddenShadow(target, true);
    expect(target.setHasShadow).toHaveBeenLastCalledWith(false);
    applyCaptureHiddenShadow(target, false);
    expect(target.setHasShadow).toHaveBeenLastCalledWith(true);
  });
});

describe("overlayWindowType", () => {
  it("is a non-activating panel on macOS only", () => {
    expect(overlayWindowType("darwin")).toEqual({ type: "panel" });
    expect(overlayWindowType("win32")).toEqual({});
    expect(overlayWindowType("linux")).toEqual({});
  });
});

describe("showFocusableOverlay", () => {
  const fake = () => {
    const calls: string[] = [];
    return {
      calls,
      target: {
        show: () => calls.push("show"),
        showInactive: () => calls.push("showInactive"),
        focus: () => calls.push("focus"),
      },
    };
  };

  it("never calls show() on macOS: it activates the app", () => {
    const { calls, target } = fake();
    showFocusableOverlay(target, "darwin");
    expect(calls).toEqual(["showInactive", "focus"]);
  });

  it("keeps show() elsewhere", () => {
    for (const platform of ["win32", "linux"] as const) {
      const { calls, target } = fake();
      showFocusableOverlay(target, platform);
      expect(calls).toEqual(["show"]);
    }
  });
});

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

const HIDDEN = { visible: false, canHide: true } as const;
const VISIBLE = { visible: true, canHide: true } as const;
const CANNOT_HIDE = { visible: true, canHide: false } as const;

describe("mainWindowMaterial (at construction: every launch starts hidden, ADR-0066)", () => {
  it("opens in the macOS material over a transparent background when the app can hide", () => {
    expect(mainWindowMaterial("darwin", { canHide: true })).toEqual({
      backgroundColor: "#00000000",
      vibrancy: "under-window",
      visualEffectState: "active",
    });
  });

  it("opens in acrylic on Windows when the app can hide", () => {
    expect(mainWindowMaterial("win32", { canHide: true })).toEqual({
      backgroundColor: "#00000000",
      backgroundMaterial: "acrylic",
    });
  });

  it("opens solid where the app cannot hide: Linux, or the dev control build", () => {
    expect(mainWindowMaterial("linux", { canHide: false })).toEqual({ backgroundColor: "#121318" });
    expect(mainWindowMaterial("darwin", { canHide: false })).toEqual({
      backgroundColor: "#121318",
    });
    expect(mainWindowMaterial("win32", { canHide: false })).toEqual({ backgroundColor: "#121318" });
  });

  /**
   * The main window keeps its frame, and a framed window already has the right
   * answer for both. `transparent: true` on a framed, resizable window is how
   * you get one that cannot be seen at all — and the OS material does not need it.
   */
  it("never touches transparency or the window shadow", () => {
    for (const platform of ["darwin", "win32", "linux"] as const) {
      for (const canHide of [true, false]) {
        expect(mainWindowMaterial(platform, { canHide })).not.toHaveProperty("transparent");
        expect(mainWindowMaterial(platform, { canHide })).not.toHaveProperty("hasShadow");
      }
    }
  });
});

describe("mainWindowMaterialCalls (at runtime, from the derived status)", () => {
  it("macOS: hidden puts vibrancy back over a transparent background; visible removes it and goes solid", () => {
    expect(mainWindowMaterialCalls("darwin", HIDDEN)).toEqual([
      { call: "setBackgroundColor", args: ["#00000000"] },
      { call: "setVibrancy", args: ["under-window"] },
    ]);
    expect(mainWindowMaterialCalls("darwin", VISIBLE)).toEqual([
      { call: "setBackgroundColor", args: ["#121318"] },
      { call: "setVibrancy", args: [null] },
    ]);
  });

  it("Windows: hidden is acrylic; visible is no material and solid", () => {
    expect(mainWindowMaterialCalls("win32", HIDDEN)).toEqual([
      { call: "setBackgroundColor", args: ["#00000000"] },
      { call: "setBackgroundMaterial", args: ["acrylic"] },
    ]);
    expect(mainWindowMaterialCalls("win32", VISIBLE)).toEqual([
      { call: "setBackgroundColor", args: ["#121318"] },
      { call: "setBackgroundMaterial", args: ["none"] },
    ]);
  });

  it("is solid whenever the app cannot hide, whatever the platform", () => {
    expect(mainWindowMaterialCalls("darwin", CANNOT_HIDE)).toEqual([
      { call: "setBackgroundColor", args: ["#121318"] },
      { call: "setVibrancy", args: [null] },
    ]);
  });

  it("does nothing on Linux, which has no material to switch", () => {
    expect(mainWindowMaterialCalls("linux", CANNOT_HIDE)).toEqual([]);
  });
});
