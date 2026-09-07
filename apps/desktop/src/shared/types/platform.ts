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

/**
 * Node's own platform names mapped onto this app's. Lives here rather than
 * beside the IPC handler that calls it so it can be tested without widening
 * that module's exports: it is a pure function over a string and imports
 * nothing from Node. Anything that is not macOS or Windows is treated as
 * Linux, which is what every other desktop this app could run on behaves as.
 */
export function platformFromNodePlatform(nodePlatform: string): Platform {
  if (nodePlatform === "darwin") return "mac";
  if (nodePlatform === "win32") return "windows";
  return "linux";
}
