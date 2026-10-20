import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, type ElectronApplication } from "@playwright/test";
import { PNG } from "pngjs";

/**
 * Shared plumbing for the Phase 2 acceptance test
 * (`docs/execution-plan.md`). Every helper here launches a genuinely
 * separate OS process via Playwright's `_electron.launch()` — this suite's
 * entire premise is that the capture check (`runCaptureProbe`) happens from
 * outside the protected window's own process.
 */

export const OUTPUT_DIR = join(__dirname, "output");
mkdirSync(OUTPUT_DIR, { recursive: true });

/** The real, built app entry — same file the Phase 1 smoke test drives, never the dev server. */
const APP_ENTRY = join(__dirname, "../../out/main/index.js");
const CAPTURE_PROBE_ENTRY = join(__dirname, "capture-probe.cjs");
const STAND_IN_ENTRY = join(__dirname, "stand-in-window.cjs");

/** Chromium's sandbox has no SUID helper on headless CI runners — see e2e/app.spec.ts for the identical rationale. */
function ciArgs(): string[] {
  return process.env.CI ? ["--no-sandbox"] : [];
}

/**
 * Starts from the real `process.env` and applies overrides, dropping any key
 * whose override is `undefined` instead of passing the literal string
 * `"undefined"` through — Playwright's `env` option (and Node's own
 * `child_process`) takes plain string values only.
 */
function withEnv(overrides: Record<string, string | undefined>): Record<string, string> {
  const merged: Record<string, string | undefined> = { ...process.env, ...overrides };
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(merged)) {
    if (value !== undefined) result[key] = value;
  }
  return result;
}

export interface OverlayAppHandle {
  app: ElectronApplication;
  userDataDir: string;
}

export async function launchOverlayApp(
  options: { markerColor?: string; disableContentProtection?: boolean } = {},
): Promise<OverlayAppHandle> {
  const userDataDir = mkdtempSync(join(tmpdir(), "invisible-assistant-overlay-acceptance-"));
  const env = withEnv({
    OVERLAY_ACCEPTANCE_MARKER_COLOR: options.markerColor,
    // Explicitly forced to undefined (not just omitted) when not requested,
    // so a developer's own shell environment can never leak this override
    // into a run that didn't ask for it.
    OVERLAY_DISABLE_CONTENT_PROTECTION: options.disableContentProtection ? "1" : undefined,
  });

  const app = await electron.launch({
    args: [APP_ENTRY, `--user-data-dir=${userDataDir}`, ...ciArgs()],
    env,
  });

  // All three windows always exist (`src/main/index.ts`), but the window
  // router (`src/main/windows/window-router.ts`) keeps the base app and the
  // panel hidden for as long as `OVERLAY_ACCEPTANCE_MARKER_COLOR` is set —
  // every launch this harness makes. The widget is the only visible one, and
  // the lookups below find it by its `data:` marker page rather than by
  // `?surface=`, which that page does not carry. Asserting the count here is
  // what makes "the visible one is the widget" a checked fact rather than an
  // assumption the rest of the file leans on.
  await waitUntil(async () => {
    const visibleCount = await app.evaluate(
      ({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().filter((window) => window.isVisible()).length,
    );
    return visibleCount === 1;
  }, 5_000);

  return { app, userDataDir };
}

export async function closeOverlayApp(handle: OverlayAppHandle): Promise<void> {
  await handle.app.close();
  rmSync(handle.userDataDir, { recursive: true, force: true });
}

export async function launchStandIn(
  options: { fullscreen?: boolean; background?: string } = {},
): Promise<ElectronApplication> {
  const env = withEnv({
    STAND_IN_FULLSCREEN: options.fullscreen ? "1" : undefined,
    STAND_IN_BACKGROUND: options.background,
  });

  return electron.launch({ args: [STAND_IN_ENTRY, ...ciArgs()], env });
}

export interface CaptureProbeResult {
  ok: boolean;
  reason?: string;
  permissionStatus?: string;
  pngPath?: string;
  sourceId?: string;
  sourceName?: string;
  width?: number;
  height?: number;
  message?: string;
}

/**
 * Launches `capture-probe.cjs` as its own Electron process, waits for it to
 * self-terminate (it always calls `app.exit()`, success or failure — see the
 * script), and returns its JSON report. Never calls `.close()` on the probe
 * app: it has already quit itself by the time this resolves, and asking
 * Playwright to quit an already-exited process is unnecessary risk for zero
 * benefit here.
 */
export async function runCaptureProbe(outputName: string): Promise<CaptureProbeResult> {
  const pngPath = join(OUTPUT_DIR, `${outputName}.png`);
  const resultPath = join(OUTPUT_DIR, `${outputName}.json`);

  const probeApp = await electron.launch({
    args: [CAPTURE_PROBE_ENTRY, ...ciArgs()],
    env: withEnv({
      CAPTURE_PROBE_OUTPUT_PNG: pngPath,
      CAPTURE_PROBE_RESULT_JSON: resultPath,
    }),
  });

  await waitForProcessExit(probeApp);

  return JSON.parse(readFileSync(resultPath, "utf8")) as CaptureProbeResult;
}

/**
 * The upfront gate `docs/execution-plan.md` Phase 2 requires: check the
 * macOS Screen Recording permission *before* attempting steps 2/3, and never
 * fabricate or work around a missing grant. Runs the same `capture-probe.cjs`
 * process, in its cheap permission-only mode, so this is the exact same
 * check steps 2/3 themselves perform — not a separate, possibly-diverging
 * implementation of "check the permission."
 */
export async function checkScreenRecordingPermission(): Promise<CaptureProbeResult> {
  const resultPath = join(OUTPUT_DIR, "permission-check.json");
  const probeApp = await electron.launch({
    args: [CAPTURE_PROBE_ENTRY, ...ciArgs()],
    env: withEnv({
      CAPTURE_PROBE_OUTPUT_PNG: join(OUTPUT_DIR, "permission-check-unused.png"),
      CAPTURE_PROBE_RESULT_JSON: resultPath,
      CAPTURE_PROBE_CHECK_PERMISSION_ONLY: "1",
    }),
  });
  await waitForProcessExit(probeApp);
  return JSON.parse(readFileSync(resultPath, "utf8")) as CaptureProbeResult;
}

function waitForProcessExit(app: ElectronApplication): Promise<void> {
  const proc = app.process();
  if (proc.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => proc.once("exit", () => resolve()));
}

export interface OverlayWindowLiveState {
  isVisible: boolean;
  isFocused: boolean;
  isAlwaysOnTop: boolean;
}

export async function overlayWindowState(
  app: ElectronApplication,
): Promise<OverlayWindowLiveState> {
  return app.evaluate(({ BrowserWindow }) => {
    // The session window, identified by its own URL — except in
    // acceptance-marker mode, where it is a `data:` URL with no `surface=`
    // query, so the fallback (`launchOverlayApp` asserts exactly one window
    // is visible) is what actually resolves it there.
    const window =
      BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().includes("surface=widget"),
      ) ??
      // Acceptance-marker mode: the widget loads a `data:` page with no
      // `surface=` query, so it is found by that instead. Never by index —
      // the app has three windows now and the first one is the base app,
      // which this harness keeps hidden, so an index fallback resolves to a
      // window that is never visible and every wait times out.
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith("data:"));
    return {
      isVisible: window ? window.isVisible() : false,
      isFocused: window ? window.isFocused() : false,
      isAlwaysOnTop: window ? window.isAlwaysOnTop() : false,
    };
  });
}

export interface StandInLiveState {
  isVisible: boolean;
  isFocused: boolean;
  isFullScreen: boolean;
}

export async function standInState(app: ElectronApplication): Promise<StandInLiveState> {
  return app.evaluate(({ BrowserWindow }) => {
    // The stand-in app is a separate process with exactly one window and no
    // `?surface=` of its own, so the `data:` branch is what resolves it.
    const window =
      BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().includes("surface=widget"),
      ) ??
      // Acceptance-marker mode: the widget loads a `data:` page with no
      // `surface=` query, so it is found by that instead. Never by index —
      // the app has three windows now and the first one is the base app,
      // which this harness keeps hidden, so an index fallback resolves to a
      // window that is never visible and every wait times out.
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith("data:"));
    return {
      isVisible: window ? window.isVisible() : false,
      isFocused: window ? window.isFocused() : false,
      isFullScreen: window ? window.isFullScreen() : false,
    };
  });
}

export async function waitUntilStandInPainted(app: ElectronApplication): Promise<void> {
  await waitUntil(async () => (await standInState(app)).isVisible, 5000);
  await sleep(500);
}

export async function hideOverlay(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    const window =
      BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().includes("surface=widget"),
      ) ??
      // Acceptance-marker mode: the widget loads a `data:` page with no
      // `surface=` query, so it is found by that instead. Never by index —
      // the app has three windows now and the first one is the base app,
      // which this harness keeps hidden, so an index fallback resolves to a
      // window that is never visible and every wait times out.
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith("data:"));
    window?.hide();
  });
}

/**
 * Mirrors `src/main/overlay/overlay-window.ts`'s own `restore()` exactly —
 * `showInactive()`, never `show()`/`focus()`. Runs the real Electron API
 * inside the real overlay process; `overlay-window.test.ts`-equivalent
 * source review confirms production code calls the same method (see
 * `src/main/overlay/overlay-window.ts`, which has no `electron` mock to unit
 * test against — this E2E check is where that call is actually exercised).
 */
export async function restoreOverlay(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    const window =
      BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().includes("surface=widget"),
      ) ??
      // Acceptance-marker mode: the widget loads a `data:` page with no
      // `surface=` query, so it is found by that instead. Never by index —
      // the app has three windows now and the first one is the base app,
      // which this harness keeps hidden, so an index fallback resolves to a
      // window that is never visible and every wait times out.
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith("data:"));
    window?.showInactive();
  });
}

/** Polls until the overlay reports visible, then gives the compositor a brief moment to actually paint the frame a screen capture would see. */
export async function waitUntilOverlayPainted(app: ElectronApplication): Promise<void> {
  await waitUntil(async () => (await overlayWindowState(app)).isVisible, 5000);
  await sleep(500);
}

export async function waitUntil(check: () => Promise<boolean>, timeoutMs: number): Promise<void> {
  const start = Date.now();
  for (;;) {
    if (await check()) return;
    if (Date.now() - start >= timeoutMs) throw new Error(`Condition not met within ${timeoutMs}ms`);
    await sleep(100);
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * A colour used ONLY by the two preflight sanity checks below — never by the
 * actual content-protection assertions (`MARKER_HEX`/`MARKER_RGB` in
 * `overlay-acceptance.spec.ts`), so a sanity-check failure and a real
 * protection failure are never confused with each other in the saved
 * evidence.
 */
export const SANITY_CHECK_HEX = "#ff00ff";
export const SANITY_CHECK_RGB: readonly [number, number, number] = [0xff, 0x00, 0xff];

export interface SanityCheckResult {
  ok: boolean;
  detail: string;
}

/**
 * Preflight gate, run once in `beforeAll`, independent of and in addition to
 * the Screen Recording permission check: proves the capture pipeline can see
 * THIS session's own windows at all, before trusting any assertion about
 * *whether* a window is excluded.
 *
 * Why this exists: a completely ordinary, non-transparent, content-
 * protection-free window not appearing in `desktopCapturer`'s output would
 * look identical, from inside steps 2/3 alone, to content protection working
 * — a false positive. This launches exactly such a window (unrelated to any
 * overlay code, own colour never reused elsewhere) and fails loudly, with a
 * saved PNG, if it is not found — see the Phase 2 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-2--protected-overlay--highest-risk) and
 * `apps/desktop/docs/overlay-acceptance-checklist.md` for what this
 * uncovered in the environment this suite was first run in.
 */
export async function checkCapturePipelineSanity(): Promise<SanityCheckResult> {
  const standIn = await launchStandIn({ background: SANITY_CHECK_HEX });
  try {
    await waitUntilStandInPainted(standIn);
    const result = await runCaptureProbe("preflight-capture-sanity");
    if (!result.ok) {
      return { ok: false, detail: `capture-probe failed: ${JSON.stringify(result)}` };
    }
    const found = pngContainsColor(
      join(OUTPUT_DIR, "preflight-capture-sanity.png"),
      SANITY_CHECK_RGB,
    );
    return found
      ? { ok: true, detail: "a plain, unprotected window was found in a real capture, as expected" }
      : {
          ok: false,
          detail:
            "a plain, unprotected, full-area window was NOT found in a real screen capture — " +
            "this session's own windows are not reaching the actively-captured display, so " +
            "steps 2/3 cannot distinguish real content-protection from this",
        };
  } finally {
    await standIn.close();
  }
}

/**
 * Preflight gate for the OS-focus/activation-dependent assertions (step 1's
 * native full-screen check, step 4's `isFocused()` comparisons): proves this
 * session can actually grant a spawned window real OS activation/focus at
 * all. Some automated execution contexts can create and paint windows
 * (`isVisible()` true, content renders) without the OS ever treating them as
 * the active/key window — in which case `isFocused()` is `false` for every
 * window uniformly, and a focus-preservation assertion would pass for the
 * wrong reason (nothing ever had focus to lose) rather than for a real one.
 */
export async function checkWindowActivationAvailable(): Promise<SanityCheckResult> {
  const standIn = await launchStandIn({ background: "#101010" });
  try {
    await waitUntilStandInPainted(standIn);
    const focused = await waitUntilTrueOrTimeout(
      async () => (await standInState(standIn)).isFocused,
      3000,
    );
    return focused
      ? { ok: true, detail: "a freshly launched window was able to obtain real OS focus" }
      : {
          ok: false,
          detail:
            "a freshly launched window (show()+focus()+app.focus({steal:true})) never obtained " +
            "OS focus within 3s — this session cannot grant spawned windows real activation, so " +
            "isFocused()-based assertions cannot be trusted here",
        };
  } finally {
    await standIn.close();
  }
}

async function waitUntilTrueOrTimeout(
  check: () => Promise<boolean>,
  timeoutMs: number,
): Promise<boolean> {
  try {
    await waitUntil(check, timeoutMs);
    return true;
  } catch {
    return false;
  }
}

/**
 * A simple, deliberately unsophisticated colour-presence check (per
 * `docs/execution-plan.md` Phase 2's own instruction not to over-engineer
 * image diffing): decode the PNG and scan every pixel for one close to
 * `target`. `pngjs` is used only here, in the test, never in app source —
 * PNG's byte layout is unambiguous (unlike Electron's raw-bitmap format,
 * whose channel order isn't documented), which is the whole reason to decode
 * the saved file rather than trust an in-process raw buffer.
 */
export function pngContainsColor(
  pngPath: string,
  target: readonly [number, number, number],
  tolerance = 15,
): boolean {
  const png = PNG.sync.read(readFileSync(pngPath));
  const [tr, tg, tb] = target;
  for (let i = 0; i < png.data.length; i += 4) {
    const r = png.data[i];
    const g = png.data[i + 1];
    const b = png.data[i + 2];
    if (
      Math.abs(r - tr) <= tolerance &&
      Math.abs(g - tg) <= tolerance &&
      Math.abs(b - tb) <= tolerance
    ) {
      return true;
    }
  }
  return false;
}
