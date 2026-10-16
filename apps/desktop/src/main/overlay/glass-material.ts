// Type-only: erased at build/test time, so this file makes no runtime
// `electron` call and stays unit-testable with no Electron process present.
import type { BrowserWindowConstructorOptions } from "electron";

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
 * The main (base) window's background: solid, no OS material (ADR-0047). It
 * used to carry `under-window` vibrancy to match the frosted overlays; the
 * overlays are the CSS "terminal" shell now, so the main window takes the
 * same palette (`--app-page`, `--app-sidebar` in theme.css). This colour is
 * what shows before the renderer paints, the bottom of `--app-page`'s
 * gradient, so opening the window never flashes a different shade.
 *
 * The window keeps its frame and its shadow: nothing here says `transparent`
 * or `hasShadow`, because a standard framed window already has both right.
 */
export function mainWindowMaterial(_platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  return { backgroundColor: "#121318" };
}
