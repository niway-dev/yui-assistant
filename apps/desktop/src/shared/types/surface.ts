/**
 * Four windows load the same renderer bundle: the base app (configure the
 * call), the widget (the small always-visible surface that floats over the
 * call), the panel (the detached surface that used to be glued under the
 * widget), and the rail's selector popover (a small menu window beside the
 * rail, which the rail's own window is too narrow to hold). All of them read `?surface=…` from their own URL to know which one
 * they are.
 */
export const APP_SURFACES = ["main", "widget", "panel", "popover"] as const;
export type AppSurface = (typeof APP_SURFACES)[number];

/**
 * Which surface a window renders, from its own URL. Returns the surface it
 * names when that name is a known, non-`"main"` surface; anything else —
 * missing, empty, malformed, or a retired name like `"session"` — falls back
 * to `"main"` so a window with a stale or bad URL still renders the base app
 * instead of coming up blank.
 */
export function resolveSurface(search: string): AppSurface {
  const value = new URLSearchParams(search).get("surface");
  return APP_SURFACES.includes(value as AppSurface) ? (value as AppSurface) : "main";
}
