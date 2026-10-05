import { join } from "node:path";

/**
 * Electron derives the default `userData` directory from `app.getName()` —
 * which follows electron-builder's `productName` (the *display* name) in a
 * packaged build, or package.json's `name` field in dev, unless overridden.
 *
 * ADR-0028 renames the display name to "Yui" without renaming anything else.
 * That must not move `userData`: this app has always run, in dev and in
 * every `package:dev` build so far, under the name "desktop" — this file's
 * sibling `package.json`'s `name` field, unrelated to `productName` — and
 * ADR-0006 forbids an automatic import of old data into a new, empty folder.
 * A person's sessions, profiles, credentials and downloaded models already
 * live under this exact name; a display-name rename must not orphan them.
 *
 * `resolvePinnedUserDataPath` is the pure decision — kept free of Electron
 * so it can be unit-tested directly, the same reason `SettingsStore` takes
 * its file path as a constructor argument instead of calling
 * `app.getPath("userData")` itself. The caller (`src/main/index.ts`) supplies
 * `app.commandLine.hasSwitch("user-data-dir")` and `app.getPath("appData")`,
 * and calls `app.setPath("userData", …)` with the result, before anything
 * else touches `userData` — `app.requestSingleInstanceLock()`, a few lines
 * below the call site, is the first thing that does.
 */
export const PINNED_USER_DATA_DIR_NAME = "desktop";

/**
 * Returns the fixed path to pin `userData` to, or `null` when the caller
 * must leave Electron's own resolution alone.
 *
 * `hasUserDataDirOverride` is true when an explicit `--user-data-dir` switch
 * is present — every Playwright e2e suite passes one for its own throwaway
 * profile, and that override must win over this pin, or every e2e run would
 * read and write the real, shared data directory instead of its own temp
 * one.
 *
 * `appDataPath` is `app.getPath("appData")`: the OS-level parent directory
 * (`~/Library/Application Support` on macOS, `%APPDATA%` on Windows,
 * `~/.config` on Linux) that Electron resolves independently of the app's
 * display name, so the fixed path below stays correct regardless of what
 * `productName` becomes.
 */
export function resolvePinnedUserDataPath(
  hasUserDataDirOverride: boolean,
  appDataPath: string,
): string | null {
  if (hasUserDataDirOverride) return null;
  return join(appDataPath, PINNED_USER_DATA_DIR_NAME);
}
