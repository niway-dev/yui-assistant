import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test, type ElectronApplication } from "@playwright/test";

/**
 * Real live capture, in the real built app (`out/main/index.js`, same as
 * `app.spec.ts`): starting a session must bring *both* of the widget's meters
 * to `active` with no denied channel — the regression check for ADR-0011
 * (macOS system audio stays under the Screen Recording permission, CoreAudio
 * Tap opted out).
 *
 * Capture has no standalone trigger any more: the session owns it (spec
 * "Data flow"), and of the two session windows it is the *widget* that owns
 * capture — `useSessionCapture` is mounted by the widget's surface and by
 * nothing else, which is why its meters are the only ones there are. So this
 * drives the real flow end to end — onboarding, a profile, Home's Start, the
 * widget — rather than a test-only Start button.
 *
 * This needs real OS grants, so it self-skips honestly rather than faking a
 * pass: on macOS, Screen Recording and Microphone must both read `granted`
 * for the *responsible process* (when Playwright launches the dev Electron
 * binary from a terminal, that is the terminal/IDE — see ADR-0011). CI
 * runners have neither, and Windows/Linux have no real hardware here.
 */
const APP_ENTRY = join(__dirname, "../out/main/index.js");

/**
 * Which of the three windows the OS is showing, read from main itself rather
 * than inferred from the renderer — "back to the base app" is a window-router
 * decision (`src/main/windows/window-router.ts`), and only main can see it.
 *
 * All three are named, not just the one being watched: `onSessionClosed`
 * hides the widget *and* the panel and shows main, so naming only two of them
 * would let a panel left on screen after Stop pass unnoticed. The surface
 * names are the ones the router actually loads (`AppSurface`) — a lookup for
 * a surface that no longer exists resolves to `undefined` and reads as
 * "hidden", which is a silently passing assertion rather than a failing one.
 */
function visibleWindows(
  app: ElectronApplication,
): Promise<{ main: boolean; widget: boolean; panel: boolean }> {
  return app.evaluate(({ BrowserWindow }) => {
    const bySurface = (surface: string) =>
      BrowserWindow.getAllWindows().find((window) =>
        window.webContents.getURL().includes(`surface=${surface}`),
      );
    return {
      main: bySurface("main")?.isVisible() ?? false,
      widget: bySurface("widget")?.isVisible() ?? false,
      panel: bySurface("panel")?.isVisible() ?? false,
    };
  });
}

test("a session brings both of the widget's meters live, and Stop returns to the base app", async () => {
  test.skip(
    process.platform !== "darwin",
    "verified by hand on macOS only (Phase 0 entry: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-0--repository-and-provenance-foundation)",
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

    // Not `app.firstWindow()`: it resolves on Playwright's first `page` event
    // (CDP attach order), not window creation order — with all three windows
    // created in the same tick (`src/main/index.ts`) that can return the
    // widget or the panel instead of the base app. Wait for the base window by
    // its own URL instead, the same idiom the other suites use.
    const page =
      app.windows().find((p) => p.url().includes("surface=main")) ??
      (await app.waitForEvent("window", { predicate: (p) => p.url().includes("surface=main") }));
    await page.waitForLoadState("domcontentloaded");

    // Fresh profile → first-run onboarding is up; it is not what is under test.
    await page.getByRole("button", { name: "Set up later" }).click();

    // A session needs a profile, and a fresh profile directory has none.
    // Created through the app's own UI, like every other step here. The
    // sidebar's nav items carry a count badge, so this button's accessible
    // name is "Profiles 0", not "Profiles" — match on the prefix instead.
    await page.getByRole("button", { name: /^Profiles/ }).click();
    await page.getByPlaceholder("New profile name").fill("Meters");
    await page.getByRole("button", { name: "New profile", exact: true }).click();
    await expect(page.getByRole("button", { name: "Meters", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Home", exact: true }).click();
    await page.getByRole("button", { name: "Start session" }).click();

    const sessionPage =
      app.windows().find((p) => p.url().includes("surface=widget")) ??
      (await app.waitForEvent("window", { predicate: (p) => p.url().includes("surface=widget") }));
    await sessionPage.waitForLoadState("domcontentloaded");

    // The meters are drawn in the expanded widget only — the collapsed bar is
    // controls and a timer (spec "Widget — collapsed").
    const widget = sessionPage.getByTestId("widget");
    await widget.getByRole("button", { name: "Expand" }).click();
    await expect(widget).toHaveAttribute("data-state", "expanded");

    // Scoped to the widget's descendants, so the widget's own
    // `data-state="expanded"` is not one of the matches: inside it, `data-state`
    // belongs to the two meters and nothing else.
    await expect(widget.locator('[data-state="active"]')).toHaveCount(2, { timeout: 15_000 });
    await expect(
      widget.locator('[data-state="denied"], [data-state="unavailable"], [data-state="available"]'),
    ).toHaveCount(0);

    // Stop closes the session, and the router hands the screen back
    // (`onSessionClosed`) — the one observable that "the call ended" really
    // happened rather than the widget merely redrawing. Both session windows
    // have to go: the panel is its own window now, and a panel still floating
    // over the base app after Stop is exactly the failure this asserts away.
    await widget.getByRole("button", { name: /^Stop/ }).click();
    await expect
      .poll(() => visibleWindows(app), { timeout: 15_000 })
      .toEqual({
        main: true,
        widget: false,
        panel: false,
      });
  } finally {
    await app.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
});
