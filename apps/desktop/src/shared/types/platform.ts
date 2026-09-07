/**
 * The desktop platform the app is running on. `navigator.platform` is
 * deprecated and its values (e.g. `"MacIntel"`) do not match Node's
 * `process.platform` (`"darwin"`) either — main reports one of these instead,
 * over `DesktopApi.app.getPlatform()`, so the renderer never has to sniff.
 */
export const PLATFORMS = ["mac", "windows", "linux"] as const;
export type Platform = (typeof PLATFORMS)[number];

export function isPlatform(value: unknown): value is Platform {
  return typeof value === "string" && (PLATFORMS as readonly string[]).includes(value);
}
