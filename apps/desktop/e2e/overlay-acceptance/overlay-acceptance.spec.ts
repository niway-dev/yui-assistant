import { expect, test } from "@playwright/test";
import {
  checkCapturePipelineSanity,
  checkScreenRecordingPermission,
  checkWindowActivationAvailable,
  closeOverlayApp,
  hideOverlay,
  launchOverlayApp,
  launchStandIn,
  overlayWindowState,
  pngContainsColor,
  restoreOverlay,
  runCaptureProbe,
  standInState,
  waitUntil,
  waitUntilOverlayPainted,
  waitUntilStandInPainted,
  type OverlayAppHandle,
} from "./helpers";

/**
 * The Phase 2 acceptance test (`docs/execution-plan.md`,
 * `09-reimplementation-reference.md` §1's four-step platform boundary test).
 * This is the actual deliverable of Phase 2, not the window code — see the
 * phase's own framing. Every one of the four steps below launches genuinely
 * separate Electron OS processes (never the app capturing itself) and, for
 * steps 2/3, saves the captured screen as a real PNG under
 * `e2e/overlay-acceptance/output/` for independent inspection.
 *
 * Run with `bun run test:e2e:overlay` (builds first). Deliberately NOT part
 * of `bun run test:e2e` / CI: it requires the macOS Screen Recording OS
 * permission already granted, AND a session that actually composites this
 * process tree's windows onto the real, captured display — see the two
 * preflight checks in `beforeAll` below and the Phase 2
 * entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk) for what running this in a constrained automated environment
 * uncovered.
 *
 * Three independent preconditions gate different parts of this suite, and
 * each is checked for real rather than assumed:
 *   - `screenRecordingGranted` — the macOS Screen Recording OS permission.
 *   - `capturePipelineSane` — proves this session's own windows actually
 *     reach the real, captured display at all (see `checkCapturePipelineSanity`
 *     in `helpers.ts`) — without this, "the marker wasn't found" could mean
 *     "protection worked" OR "this window is never shown on the real screen
 *     for unrelated reasons," and steps 2/3 cannot tell those apart.
 *   - `windowActivationAvailable` — proves this session can grant a spawned
 *     window real OS focus at all (see `checkWindowActivationAvailable`) —
 *     without this, every `isFocused()` reads false regardless of what the
 *     app under test does, and a focus-preservation assertion would pass for
 *     the wrong reason.
 */

// A saturated, deliberately unusual colour: unlikely to occur by coincidence
// anywhere else on a real screen, so a "was it found anywhere in the
// captured pixels" scan is a meaningful signal without needing to know the
// window's exact on-screen position. Never reused for the preflight sanity
// checks (see SANITY_CHECK_HEX in helpers.ts) — a sanity-check finding and a
// real protection finding must never be confusable.
const MARKER_HEX = "#12db95";
const MARKER_RGB: readonly [number, number, number] = [0x12, 0xdb, 0x95];

test.describe.serial("Phase 2 — protected overlay acceptance", () => {
  test.describe.configure({ timeout: 120_000 });

  let screenRecordingGranted = false;
  let capturePipelineSane = false;
  let windowActivationAvailable = false;

  test.beforeAll(async () => {
    const permission = await checkScreenRecordingPermission();
    screenRecordingGranted = permission.ok;
    console.log(
      `[overlay-acceptance] Screen Recording permission: ${permission.permissionStatus ?? "unknown"} (ok=${permission.ok})`,
    );

    if (screenRecordingGranted) {
      const sanity = await checkCapturePipelineSanity();
      capturePipelineSane = sanity.ok;
      console.log(`[overlay-acceptance] Capture pipeline sanity: ${sanity.detail}`);
    } else {
      console.log("[overlay-acceptance] Capture pipeline sanity: skipped (permission not granted)");
    }

    const activation = await checkWindowActivationAvailable();
    windowActivationAvailable = activation.ok;
    console.log(`[overlay-acceptance] Window activation availability: ${activation.detail}`);
  });

  test("step 1a — the overlay window is visible and always-on-top", async () => {
    const overlay = await launchOverlayApp({ markerColor: MARKER_HEX });
    try {
      await waitUntilOverlayPainted(overlay.app);
      const state = await overlayWindowState(overlay.app);
      expect(state.isVisible).toBe(true);
      // Real Electron/OS behaviour, not a stub: `isAlwaysOnTop()` reflects
      // whatever `platformOverlayActions()` actually called against this
      // live window (src/main/overlay/overlay-window.ts).
      expect(state.isAlwaysOnTop).toBe(true);

      // Visual proof the overlay actually rendered the marker — via
      // Playwright's CDP connection to the overlay's own renderer, which is
      // unaffected by content protection (protection only changes what
      // *other processes'* screen captures see, never what the window
      // itself renders).
      const page = await overlay.app.firstWindow();
      await page.screenshot({ path: `${__dirname}/output/step1-overlay-own-render.png` });
    } finally {
      await closeOverlayApp(overlay);
    }
  });

  test("step 1b — the overlay stays visible and always-on-top over a genuinely full-screen stand-in app", async () => {
    test.skip(
      !windowActivationAvailable,
      "This session cannot grant a spawned window real OS focus/activation, so macOS never " +
        "completes the native full-screen transition here (confirmed by the beforeAll preflight, " +
        "not assumed) — see the Phase 2 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk) and the manual checklist.",
    );

    const standIn = await launchStandIn({ fullscreen: true, background: "#202020" });
    const overlay = await launchOverlayApp({ markerColor: MARKER_HEX });
    try {
      await waitUntil(async () => (await standInState(standIn)).isFullScreen, 10_000);
      await waitUntilOverlayPainted(overlay.app);

      const overlayState = await overlayWindowState(overlay.app);
      expect(overlayState.isVisible).toBe(true);
      expect(overlayState.isAlwaysOnTop).toBe(true);
      expect((await standInState(standIn)).isFullScreen).toBe(true);
    } finally {
      await closeOverlayApp(overlay);
      await standIn.close();
    }
  });

  test("step 2 — an entire-display capture from a separate process excludes the protected overlay", async () => {
    test.skip(
      !screenRecordingGranted,
      "Screen Recording permission not granted — see beforeAll log",
    );
    test.skip(
      !capturePipelineSane,
      "Capture pipeline sanity check failed: this session's own windows do not reach the real " +
        "captured display, so an absent marker here would not prove content protection works — " +
        "see beforeAll log and the Phase 2 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk)",
    );

    const overlay = await launchOverlayApp({ markerColor: MARKER_HEX });
    try {
      await waitUntilOverlayPainted(overlay.app);

      const result = await runCaptureProbe("step2-protected-capture");
      expect(result.ok, `capture-probe failed: ${JSON.stringify(result)}`).toBe(true);
    } finally {
      await closeOverlayApp(overlay);
    }

    const found = pngContainsColor(`${__dirname}/output/step2-protected-capture.png`, MARKER_RGB);
    // The core claim of this whole phase: with real content protection on,
    // the marker — filling the overlay window edge-to-edge — is nowhere in
    // a real, separate-process, whole-display capture.
    expect(found).toBe(false);
  });

  test("step 3 — the negative case: a control build with protection disabled DOES appear in the same capture path", async () => {
    test.skip(
      !screenRecordingGranted,
      "Screen Recording permission not granted — see beforeAll log",
    );
    test.skip(
      !capturePipelineSane,
      "Capture pipeline sanity check failed — see beforeAll log and the Phase 2 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk)",
    );

    const overlay = await launchOverlayApp({
      markerColor: MARKER_HEX,
      disableContentProtection: true,
    });
    try {
      await waitUntilOverlayPainted(overlay.app);

      const result = await runCaptureProbe("step3-control-capture");
      expect(result.ok, `capture-probe failed: ${JSON.stringify(result)}`).toBe(true);
    } finally {
      await closeOverlayApp(overlay);
    }

    const found = pngContainsColor(`${__dirname}/output/step3-control-capture.png`, MARKER_RGB);
    // Proves the capture path itself is real: with the same marker, same
    // window, protection merely turned off, the exact same capture pipeline
    // that saw nothing in step 2 now sees the marker.
    expect(found).toBe(true);
  });

  test("step 4a — hide()/restore() correctly toggle visibility, and restore() never calls show()/focus()", async () => {
    const overlay = await launchOverlayApp({ markerColor: MARKER_HEX });
    try {
      await waitUntilOverlayPainted(overlay.app);

      await hideOverlay(overlay.app);
      await waitUntil(async () => !(await overlayWindowState(overlay.app)).isVisible, 5_000);
      expect((await overlayWindowState(overlay.app)).isVisible).toBe(false);

      // restore() — showInactive(), never show()/focus() (see helpers.ts and
      // src/main/overlay/overlay-window.ts). Regardless of whether this
      // session can grant real OS focus at all (see step 4b), `isFocused()`
      // reading false immediately after restore is still meaningful here:
      // `show()`/`focus()` and `showInactive()` are documented by Electron to
      // differ in exactly this — only the former requests activation.
      await restoreOverlay(overlay.app);
      await waitUntil(async () => (await overlayWindowState(overlay.app)).isVisible, 5_000);
      const afterRestore = await overlayWindowState(overlay.app);
      expect(afterRestore.isVisible).toBe(true);
      expect(afterRestore.isFocused).toBe(false);
    } finally {
      await closeOverlayApp(overlay);
    }
  });

  test("step 4b — hide, restore, and a separate-process capture never move OS focus away from the other app", async () => {
    test.skip(
      !windowActivationAvailable,
      "This session cannot grant any spawned window real OS focus (confirmed by the beforeAll " +
        "preflight) — a focus-preservation assertion would pass trivially (nothing ever had focus " +
        "to lose), not for the reason this test exists to prove. See the Phase 2 entry: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk",
    );

    const standIn = await launchStandIn({ fullscreen: false, background: "#202020" });
    let overlay: OverlayAppHandle | undefined;

    try {
      await waitUntilStandInPainted(standIn);
      overlay = await launchOverlayApp({ markerColor: MARKER_HEX });
      await waitUntilOverlayPainted(overlay.app);

      // Baseline: the stand-in — not the overlay — holds OS focus, exactly
      // as a real meeting app would while the overlay sits above it.
      expect((await standInState(standIn)).isFocused).toBe(true);

      await hideOverlay(overlay.app);
      await waitUntil(async () => !(await overlayWindowState(overlay!.app)).isVisible, 5_000);
      expect((await standInState(standIn)).isFocused).toBe(true);

      await restoreOverlay(overlay.app);
      await waitUntil(async () => (await overlayWindowState(overlay!.app)).isVisible, 5_000);
      expect((await overlayWindowState(overlay.app)).isFocused).toBe(false);
      expect((await standInState(standIn)).isFocused).toBe(true);

      // "Screenshot operations don't steal focus" — the only screenshot
      // operation this phase has is the separate-process desktopCapturer
      // capture itself (the manual in-app screenshot shortcut is Phase 7,
      // not built yet); confirm running it doesn't disturb focus either.
      if (screenRecordingGranted && capturePipelineSane) {
        await runCaptureProbe("step4-focus-during-capture");
        expect((await standInState(standIn)).isFocused).toBe(true);
      }
    } finally {
      if (overlay) await closeOverlayApp(overlay);
      await standIn.close();
    }
  });
});
