/**
 * Two windows load the same renderer bundle: the base app (configure the
 * call) and the session window (widget + panel floating over the call).
 * Both read `?surface=…` from their own URL to know which one they are.
 */
export const APP_SURFACES = ["main", "session"] as const;
export type AppSurface = (typeof APP_SURFACES)[number];

/** Which surface a window renders, from its own URL — `?surface=session` for the session window, anything else is the base app. */
export function resolveSurface(search: string): AppSurface {
  return new URLSearchParams(search).get("surface") === "session" ? "session" : "main";
}
