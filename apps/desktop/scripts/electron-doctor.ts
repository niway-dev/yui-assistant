import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/**
 * Reports whether the Electron binary matches the pinned `electron` package.
 * It never installs: `bun install` no longer downloads the binary (no
 * `postinstall`, per general-knowledge/desktop/native-dependencies.md), so the
 * paths that launch Electron call `bun run setup:electron` explicitly and this
 * check tells a developer when that has not happened yet.
 *
 * The stamp is Electron's own: `install-electron` writes `dist/version` and
 * `path.txt` inside `node_modules/electron`. A fresh install wipes both and an
 * Electron bump makes `dist/version` mismatch — exactly when a download is due.
 */
export function electronBinaryStatus(): { ok: boolean; message: string } {
  const packageJson = createRequire(import.meta.url).resolve("electron/package.json");
  const root = dirname(packageJson);
  const pinned = (JSON.parse(readFileSync(packageJson, "utf-8")) as { version: string }).version;
  let installed: string;
  try {
    installed = readFileSync(join(root, "dist", "version"), "utf-8")
      .trim()
      .replace(/^v/, "");
    readFileSync(join(root, "path.txt"), "utf-8");
  } catch {
    return {
      ok: false,
      message: `MISSING: Electron ${pinned} binary is not downloaded\n  → bun run setup:electron`,
    };
  }
  if (installed !== pinned) {
    return {
      ok: false,
      message: `STALE: Electron binary is ${installed}, package pins ${pinned}\n  → bun run setup:electron`,
    };
  }
  return { ok: true, message: `OK: Electron ${pinned} binary — ${join(root, "dist")}` };
}

if (import.meta.main) {
  const status = electronBinaryStatus();
  (status.ok ? console.log : console.error)(status.message);
  if (!status.ok) process.exitCode = 1;
}
