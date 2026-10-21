import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { PINNED_USER_DATA_DIR_NAME } from "../src/main/infrastructure/pinned-user-data";

/**
 * Sets `hasCompletedOnboarding` back to `false` in this Mac's `settings.json`, so the next
 * sign-in opens the setup wizard as on a first run. Local testing only (macOS).
 *
 * The flag is stored per Mac, not per account: signing in with another account does not
 * show the wizard again. `setupVersion` and every other setting are left as they are.
 *
 * Refuses while the app is running: it holds the settings in memory and would write `true`
 * back on its next save. Keeps a copy of the previous file as `settings.json.before-reset`.
 */
const userData = join(homedir(), "Library", "Application Support", PINNED_USER_DATA_DIR_NAME);
const settingsPath = join(userData, "settings.json");

function appIsRunning(): boolean {
  const result = spawnSync("pgrep", ["-f", `user-data-dir=${userData}`], { encoding: "utf8" });
  return result.status === 0;
}

function main(): void {
  if (!existsSync(settingsPath)) {
    console.log(`No ${settingsPath} yet: the wizard already opens on the next sign-in.`);
    return;
  }
  if (appIsRunning()) throw new Error("the app is running. Quit it (⌘Q) and run this again.");

  const settings = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
  if (settings.hasCompletedOnboarding === false) {
    console.log("hasCompletedOnboarding is already false. Nothing to change.");
    return;
  }
  copyFileSync(settingsPath, `${settingsPath}.before-reset`);
  settings.hasCompletedOnboarding = false;
  // A temp file, then a rename: a crash mid-write never leaves a truncated settings.json.
  const tempPath = `${settingsPath}.tmp`;
  writeFileSync(tempPath, `${JSON.stringify(settings, null, 2)}\n`);
  renameSync(tempPath, settingsPath);
  console.log(`hasCompletedOnboarding set to false in ${settingsPath}`);
  console.log("Previous file kept as settings.json.before-reset. Start the app and sign in.");
}

try {
  main();
} catch (error) {
  console.error(`error: ${(error as Error).message}`);
  process.exit(1);
}
