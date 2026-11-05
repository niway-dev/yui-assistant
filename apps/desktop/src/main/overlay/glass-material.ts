// `electron` is imported type-only: erased at build/test time, so this file
// makes no runtime `electron` call and stays unit-testable with no Electron
// process present.
import type { BrowserWindowConstructorOptions } from "electron";
import { usesGhostGlass, type CaptureVisibilityStatus } from "@shared/types";

/**
 * The window options for the three overlay windows (rail, panel, rail menus):
 * a transparent, frameless window whose whole look is CSS — the "terminal"
 * shell, an almost opaque dark gradient (`--ov-shell` in theme.css). See
 * docs/adr/0047-overlay-windows-drop-the-os-glass-material.md.
 *
 * They used to carry the OS material (`vibrancy: "hud"` on macOS, acrylic on
 * Windows) for a real frosted blur. It was dropped because, in this product:
 *
 * - the material fills the window rect and macOS rounds all four of its
 *   corners or none, so the rail could not be square against the display
 *   edge and rounded inside;
 * - legibility depended on whatever was behind (a white document, a dark
 *   video), and the tint had to be tuned against the material twice over;
 * - it costs GPU on top of a video call, and behaves oddly with windows that
 *   never take focus and with capture protection.
 *
 * Square corners (`roundedCorners: false`, macOS only) so each window's CSS
 * decides its own shape. `shadow`: the OS shadow follows the drawn pixels of a
 * transparent window; the rail, which is docked to an edge and resized in
 * place, goes without one.
 */
export function overlayWindowMaterial(
  platform: NodeJS.Platform,
  options: { shadow: boolean },
): BrowserWindowConstructorOptions {
  return {
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: platform !== "linux" && options.shadow,
    ...(platform === "darwin" ? { roundedCorners: false } : {}),
  };
}

/**
 * The `type` of the three overlay windows. On macOS `"panel"` makes Electron
 * build an `NSPanel` with `NSWindowStyleMaskNonactivatingPanel`: a click or a
 * keystroke in the window never activates the app, so the menu bar (which a
 * full-display share captures) keeps naming the call's app instead of flipping
 * to Yui. The panel can still become the key window, so it keeps keyboard
 * input. Other platforms have no such window kind. See
 * docs/adr/0091-overlay-windows-never-activate-the-app.md.
 */
export function overlayWindowType(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  return platform === "darwin" ? { type: "panel" } : {};
}

/**
 * Shows a focusable overlay window (the rail menu popover) and gives it key
 * focus. On macOS `show()` activates the app (Electron calls
 * `activateIgnoringOtherApps` before ordering the window front), which flips
 * the menu bar to Yui's name in a share; the non-activating panel is ordered
 * front with `showInactive()` and made key with `focus()` instead. Pure on the
 * target so the choice is testable without a window.
 */
export function showFocusableOverlay(
  target: { show(): void; showInactive(): void; focus(): void },
  platform: NodeJS.Platform,
): void {
  if (platform === "darwin") {
    target.showInactive();
    target.focus();
  } else {
    target.show();
  }
}

/**
 * The OS window shadow while a window is protected from capture. macOS
 * excludes a protected window's pixels from a share or recording, but the
 * shadow is the window server's own layer, drawn around the window, and it is
 * still captured: a recording shows a shadowed empty rectangle exactly where
 * Yui is (seen live 2026-11-05 with a Kaipu recording; ADR-0066 amendment).
 * So a window carries its shadow only while it is visible to capture. Pure on
 * the target so each window's call site is testable without a window.
 */
export function applyCaptureHiddenShadow(
  target: { setHasShadow(hasShadow: boolean): void },
  hidden: boolean,
): void {
  target.setHasShadow(!hidden);
}

/** The main window's solid background: the bottom of `--app-page`'s gradient, so opening it never flashes another shade. */
export const MAIN_WINDOW_SOLID_BACKGROUND = "#121318";
/** Fully transparent, so the OS material shows through wherever the page paints a translucent tint. */
export const MAIN_WINDOW_GLASS_BACKGROUND = "#00000000";
/**
 * macOS: `under-window`, the material behind a window's whole content, as a
 * regular app window uses it. Kept `active` even while the window is not
 * focused, so the glass does not turn into a flat grey slab whenever the
 * person clicks into their call.
 */
export const MAIN_WINDOW_VIBRANCY = "under-window" as const;
/** Windows 11 22H2+: acrylic, the blurred translucent material. */
export const MAIN_WINDOW_BACKGROUND_MATERIAL = "acrylic" as const;

/**
 * The main (base) window's material at construction (ADR-0066, amending
 * ADR-0047's fourth decision row for this window only). Every launch starts
 * hidden from screen share, so a platform that can hide opens with the OS
 * material — `vibrancy` on macOS, acrylic on Windows — over a transparent
 * background. A platform or build that cannot hide is always visible, so it
 * opens solid, as before. `applyMainWindowMaterial` switches it at runtime.
 *
 * The window keeps its frame, its native corners and its shadow: nothing here
 * says `transparent` or `hasShadow`. `transparent` is construction-only and a
 * transparent framed window loses native resizing; the OS material does not
 * need it.
 */
export function mainWindowMaterial(
  platform: NodeJS.Platform,
  options: { canHide: boolean },
): BrowserWindowConstructorOptions {
  if (options.canHide && platform === "darwin") {
    return {
      backgroundColor: MAIN_WINDOW_GLASS_BACKGROUND,
      vibrancy: MAIN_WINDOW_VIBRANCY,
      visualEffectState: "active",
    };
  }
  if (options.canHide && platform === "win32") {
    return {
      backgroundColor: MAIN_WINDOW_GLASS_BACKGROUND,
      backgroundMaterial: MAIN_WINDOW_BACKGROUND_MATERIAL,
    };
  }
  return { backgroundColor: MAIN_WINDOW_SOLID_BACKGROUND };
}

/** One Electron call that switches the main window's material, as data. */
export type MainWindowMaterialCall =
  | { call: "setBackgroundColor"; args: [color: string] }
  | { call: "setVibrancy"; args: [type: typeof MAIN_WINDOW_VIBRANCY | null] }
  | {
      call: "setBackgroundMaterial";
      args: [material: typeof MAIN_WINDOW_BACKGROUND_MATERIAL | "none"];
    };

/**
 * The calls that put the main window in the material a status asks for, as
 * data so the decision is unit-testable without a window: ghost glass
 * (`usesGhostGlass`) puts the OS material back over a transparent
 * background; anything else removes it and paints the solid background.
 * Linux has no material to switch and is never ghost glass (it cannot hide).
 */
export function mainWindowMaterialCalls(
  platform: NodeJS.Platform,
  status: CaptureVisibilityStatus,
): readonly MainWindowMaterialCall[] {
  const glass = usesGhostGlass(status);
  const background: MainWindowMaterialCall = {
    call: "setBackgroundColor",
    args: [glass ? MAIN_WINDOW_GLASS_BACKGROUND : MAIN_WINDOW_SOLID_BACKGROUND],
  };
  if (platform === "darwin") {
    return [background, { call: "setVibrancy", args: [glass ? MAIN_WINDOW_VIBRANCY : null] }];
  }
  if (platform === "win32") {
    return [
      background,
      { call: "setBackgroundMaterial", args: [glass ? MAIN_WINDOW_BACKGROUND_MATERIAL : "none"] },
    ];
  }
  return [];
}
