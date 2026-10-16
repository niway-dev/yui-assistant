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
 * The OS material for the *main* window, which is a different kind of window:
 * a framed app window you look at for minutes, not an overlay, so it keeps
 * its frosted material.
 *
 * It keeps its frame, its shadow and its opacity-by-default shape — nothing
 * here says `transparent` or `hasShadow`, because a standard framed window
 * already has both answers right. All it takes is a clear background colour
 * so the material has somewhere to show, and the material itself.
 *
 * `under-window` rather than the overlay's `hud`: this is a window you look
 * *at* for minutes at a time with a page of body text on it, not a bar you
 * glance at, and `hud` is tuned to be dark and heavy enough to read a chip
 * against. On Linux it stays exactly the opaque page the design doc specifies.
 */
export function mainWindowMaterial(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (platform === "darwin") {
    return {
      backgroundColor: "#00000000",
      vibrancy: "under-window",
      visualEffectState: "active",
    };
  }

  if (platform === "win32") {
    return { backgroundColor: "#00000000", backgroundMaterial: "acrylic" };
  }

  // Kept in step with `--background` in `theme.css`.
  return { backgroundColor: "#0e1013" };
}
