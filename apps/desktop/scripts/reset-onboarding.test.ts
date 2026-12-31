import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PINNED_USER_DATA_DIR_NAME } from "../src/main/infrastructure/pinned-user-data";

let dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

describe.skipIf(process.platform === "win32")("reset-onboarding", () => {
  it("resets the onboarding flag and leaves the free-sessions ledger untouched", () => {
    const home = mkdtempSync(join(tmpdir(), "reset-onboarding-"));
    dirs.push(home);
    const userData = join(home, "Library", "Application Support", PINNED_USER_DATA_DIR_NAME);
    mkdirSync(userData, { recursive: true });
    const settingsPath = join(userData, "settings.json");
    const ledgerPath = join(userData, "free-sessions.json");
    writeFileSync(settingsPath, JSON.stringify({ hasCompletedOnboarding: true, locale: "en" }));
    const ledger = JSON.stringify({
      version: 1,
      introducedAt: 1000,
      entries: [{ sessionId: "session-1", to: "local" }],
    });
    writeFileSync(ledgerPath, ledger);

    const result = spawnSync("bun", [join(import.meta.dirname, "reset-onboarding.ts")], {
      env: { ...process.env, HOME: home },
      encoding: "utf8",
    });

    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(settingsPath, "utf8"))).toMatchObject({
      hasCompletedOnboarding: false,
      locale: "en",
    });
    expect(readFileSync(ledgerPath, "utf8")).toBe(ledger);
  });
});
