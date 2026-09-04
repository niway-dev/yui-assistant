import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";

/**
 * Real live capture, in the real built app (`out/main/index.js`, same as
 * `app.spec.ts`): Start capture must bring *both* meters to `active` with no
 * per-channel error — the regression check for ADR-0011 (macOS system audio
 * stays under the Screen Recording permission, CoreAudio Tap opted out).
 *
 * This needs real OS grants, so it self-skips honestly rather than faking a
 * pass: on macOS, Screen Recording and Microphone must both read `granted`
 * for the *responsible process* (when Playwright launches the dev Electron
 * binary from a terminal, that is the terminal/IDE — see ADR-0011). CI
 * runners have neither, and Windows/Linux have no real hardware here.
 */
const APP_ENTRY = join(__dirname, "../out/main/index.js");

test("the built app captures both channels for real, with no permission error", async () => {
  test.skip(
    process.platform !== "darwin",
    "verified by hand on macOS only (docs/progress.md, Phase 0)",
  );

  const userDataDir = mkdtempSync(join(tmpdir(), "invisible-assistant-e2e-capture-"));
  const args = [APP_ENTRY, `--user-data-dir=${userDataDir}`];
  if (process.env.CI) args.push("--no-sandbox");

  const app = await electron.launch({ args });
  try {
    const status = await app.evaluate(({ systemPreferences }) => ({
      microphone: systemPreferences.getMediaAccessStatus("microphone"),
      screen: systemPreferences.getMediaAccessStatus("screen"),
    }));
    test.skip(
      status.microphone !== "granted" || status.screen !== "granted",
      `needs Microphone + Screen Recording granted to the responsible process, got ${JSON.stringify(status)}`,
    );

    // ADR-0011's wiring, pinned: the feature is really off in this process.
    const disabled = await app.evaluate(({ app: electronApp }) =>
      electronApp.commandLine.getSwitchValue("disable-features"),
    );
    expect(disabled.split(",")).toContain("MacCatapLoopbackAudioForScreenShare");

    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator("h1")).toHaveText("Invisible Assistant");

    // Fresh profile → first-run onboarding is up; skip it, it is not under test here.
    await page.getByRole("button", { name: "Skip for now" }).click();

    await page.getByRole("button", { name: "Start capture" }).click();

    const active = page.locator('[data-state="active"]');
    await expect(active).toHaveCount(2, { timeout: 15_000 });
    await expect(page.getByText(/^(Microphone|System audio): /)).toHaveCount(0);
    await expect(page.locator('[data-state="denied"]')).toHaveCount(0);

    await page.getByRole("button", { name: "Stop capture" }).click();
    await expect(page.getByRole("button", { name: "Start capture" })).toBeVisible();
  } finally {
    await app.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
});
