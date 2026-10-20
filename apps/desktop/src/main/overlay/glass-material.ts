// `electron` is imported type-only: erased at build/test time, so this file
// makes no runtime `electron` call and stays unit-testable with no Electron
// process present.
import type { BrowserWindowConstructorOptions } from "electron";
import { mainWindowSupportsGlass, platformFromNodePlatform } from "@shared/types";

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

/** The main window's solid background: the bottom of `--app-page`'s gradient, so opening it never flashes another shade. */
export const MAIN_WINDOW_SOLID_BACKGROUND = "#121318";
/** Fully transparent: the page's own CSS tint is then the only thing between the content and the desktop. */
export const MAIN_WINDOW_TRANSPARENT_BACKGROUND = "#00000000";

/**
 * The main (base) window's construction options (ADR-0065, amending
 * ADR-0047's fourth row for this window). Where its CSS can show ghost glass
 * (`mainWindowSupportsGlass`: macOS, and only in a build that can hide), it
 * is a transparent window with a transparent background — exactly the
 * widget's recipe, no OS material and no blur — and the renderer paints
 * either the translucent ghost tint (hidden) or the opaque solid ground and
 * violet edge (visible). `transparent` is construction-only, which is why the
 * CSS, not main, switches between the two.
 *
 * Everywhere else it stays a solid window, as ADR-0047 chose. Electron's
 * `transparent` "does not work [on Windows] unless the window is frameless",
 * and the main window keeps its standard Windows frame; Linux cannot hide, so
 * it is always visible and solid anyway.
 *
 * The window keeps its frame and `hiddenInset` title bar on macOS; nothing
 * here touches `hasShadow` or `resizable`.
 */
export function mainWindowMaterial(
  platform: NodeJS.Platform,
  options: { canHide: boolean },
): BrowserWindowConstructorOptions {
  if (options.canHide && mainWindowSupportsGlass(platformFromNodePlatform(platform))) {
    return { transparent: true, backgroundColor: MAIN_WINDOW_TRANSPARENT_BACKGROUND };
  }
  return { backgroundColor: MAIN_WINDOW_SOLID_BACKGROUND };
}
