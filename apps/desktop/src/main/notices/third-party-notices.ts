import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

const NOTICES_FILE = "THIRD_PARTY_NOTICES.md";

export interface NoticesLocation {
  /** `process.resourcesPath`; undefined under Vitest. */
  resourcesPath: string | undefined;
  /** `app.getAppPath()`; `apps/desktop` in development. */
  appPath: string;
}

/**
 * Where the notices live. A packaged app has them in `Contents/Resources/`
 * (electron-builder `extraResources`); a development run has none there (that
 * folder is Electron's own), so it reads the repository root two levels above
 * `apps/desktop`.
 */
export function noticesRoot({ resourcesPath, appPath }: NoticesLocation): string | null {
  const candidates = [resourcesPath, resolve(appPath, "..", "..")];
  for (const candidate of candidates) {
    if (candidate && existsSync(join(candidate, NOTICES_FILE))) return candidate;
  }
  return null;
}

/**
 * The text the Licenses page shows: the notices file, then each full license
 * text from `licenses/` (they must travel with the software). Null when the
 * notices file is not found; any other read error is thrown. So the page can say so instead of showing nothing.
 */
export async function readThirdPartyNotices(location: NoticesLocation): Promise<string | null> {
  const root = noticesRoot(location);
  if (root === null) return null;
  const parts: string[] = [];
  try {
    parts.push(await readFile(join(root, NOTICES_FILE), "utf8"));
  } catch (error) {
    // Gone between the lookup and the read: same as not found. Anything else
    // (permissions, a directory) is a real fault and propagates to the caller.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const licensesDir = join(root, "licenses");
  const names = existsSync(licensesDir) ? (await readdir(licensesDir)).sort() : [];
  for (const name of names) {
    parts.push(`${"=".repeat(78)}\nlicenses/${name}\n${"=".repeat(78)}\n`);
    parts.push(await readFile(join(licensesDir, name), "utf8"));
  }
  return parts.join("\n");
}
