import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, test, type Page } from "@playwright/test";
import {
  PARAKEET_MODEL_DIR,
  SHERPA_VERSION,
  parakeetModelDirectory,
  sherpaBinaryPath,
} from "../src/main/transcription/sherpa-process";
import type { CaptureCutoff, DesktopApi } from "../src/shared/types";

/**
 * The spec's end-to-end replay test (`docs/specs/2026-09-04-live-transcription-
 * pipeline-design.md`, "Testing"), covering Phase 11 exit criteria 1–3 against
 * the *built* app (`out/main/index.js`, the same entry `app.spec.ts` drives):
 *
 *  1. fixture audio becomes `THEM` bubbles in the live thread,
 *  2. a tab switch does not stop them,
 *  3. the transcription child is gone after the session is closed.
 *
 * Only `getUserMedia` is bypassed. `OVERLAY_REPLAY_WAV_SYSTEM` makes main
 * decode the fixture and hand it to the renderer (`replay-fixtures.ts`), and
 * from there everything is production code: the real VAD, the real
 * `transcription:submit-segment` IPC, the real `TranscriptionService`, a real
 * transcription child process, and the real thread rendering.
 *
 * The fixture is `fixtures/replay-them.wav` — 4.8 s, 16 kHz mono 16-bit PCM,
 * macOS `say -v Samantha` speaking exactly:
 *
 *   "The quick brown fox jumps over the lazy dog near the river."
 *
 * followed by 1.5 s of silence (`[[slnc 1500]]`), which is what closes the VAD
 * segment. Plain, common words on purpose: the assertion below is a real
 * transcript check, not "some bubble appeared", so the words have to be ones a
 * Whisper model gets right every time. It is matched case-insensitively on a
 * distinctive fragment so punctuation or casing never fails the run.
 */
const APP_ENTRY = join(__dirname, "../out/main/index.js");
const FIXTURE = join(__dirname, "fixtures", "replay-them.wav");
const EXPECTED_TEXT = /brown fox jumps over the lazy dog/i;

/**
 * Where the local runtime is actually installed (`bun run runtimes:setup`) —
 * the app's real `userData`, since the throwaway profile this test launches
 * with has no runtime of its own.
 */
const RUNTIME_USER_DATA =
  process.env["OVERLAY_RUNTIME_USER_DATA"] ??
  join(process.env["HOME"] ?? "", "Library", "Application Support", "desktop");

test("replayed system audio becomes THEM bubbles, survives a tab switch, and leaves no child behind", async () => {
  test.skip(process.platform !== "darwin", "the local runtime is macOS-only in this plan");
  // The version and model id come from `runtime-locator.ts` itself, so a
  // runtime bump makes this test fail loudly instead of self-skipping forever
  // against a path the app no longer uses.
  const binary = sherpaBinaryPath(RUNTIME_USER_DATA);
  const model = join(parakeetModelDirectory(RUNTIME_USER_DATA), "encoder.int8.onnx");
  test.skip(
    !existsSync(binary) || !existsSync(model),
    `sherpa-onnx ${SHERPA_VERSION} or ${PARAKEET_MODEL_DIR} is not installed under ${RUNTIME_USER_DATA} — run \`bash apps/desktop/scripts/setup-local-sherpa.sh\` first`,
  );
  // Spawning the child, loading a 642 MB model and transcribing for real is far
  // past the suite's default 30 s.
  test.setTimeout(240_000);

  const userDataDir = mkdtempSync(join(tmpdir(), "invisible-assistant-e2e-replay-"));
  // A throwaway profile keeps the developer's real settings and sessions out of
  // this run, but the runtime layout has to be visible under it — symlinked,
  // never copied (the model alone is 642 MB). `rm -r` over the temp directory
  // unlinks these, it does not follow them.
  //
  // Still the *leaf*, not the whole `runtimes` directory. The reason changed
  // with the engine: Whisper wrote a `whisper-server.json` record that had to
  // land inside the temp profile, and Parakeet writes none (ADR-0025) — but
  // symlinking `runtimes` itself would still hand this run write access to the
  // developer's real profile, which is not something a test should have.
  mkdirSync(join(userDataDir, "runtimes"), { recursive: true });
  symlinkSync(
    join(RUNTIME_USER_DATA, "runtimes", "sherpa-onnx"),
    join(userDataDir, "runtimes", "sherpa-onnx"),
  );
  symlinkSync(join(RUNTIME_USER_DATA, "models"), join(userDataDir, "models"));

  // The child's pid, by difference rather than from a record file: this engine
  // writes none, and a bare `pgrep` would also match a benchmark server the
  // developer left running. Sampled before launch, so only a process this test
  // caused can be attributed to it.
  const sherpaPidsBefore = new Set(sherpaPids());

  const args = [APP_ENTRY, `--user-data-dir=${userDataDir}`];
  if (process.env.CI) args.push("--no-sandbox");

  const app = await electron.launch({
    args,
    env: { ...process.env, OVERLAY_REPLAY_WAV_SYSTEM: FIXTURE },
  });

  try {
    // Not `app.firstWindow()`: it resolves on Playwright's first `page` event
    // (CDP attach order), not window creation order — with all three windows
    // created in the same tick (`src/main/index.ts`) that can return the
    // widget or the panel instead of the base app this test drives. Wait for
    // the base window by its own URL instead.
    // Look among the windows that already exist before waiting for an event:
    // Playwright holds the app inside `whenReady()` until its own listeners are
    // wired, so the event cannot be missed here — but the two session-window
    // lookups below are written the same way, and one idiom is easier to trust
    // than two.
    const page =
      app.windows().find((p) => p.url().includes("surface=main")) ??
      (await app.waitForEvent("window", { predicate: (p) => p.url().includes("surface=main") }));
    await page.waitForLoadState("domcontentloaded");

    // Fresh profile → first-run onboarding is up; it is not what is under test.
    await page.getByRole("button", { name: "Set up later" }).click();

    // A session needs a profile, and there are none in a fresh profile
    // directory. Created through the app's own UI, like every other step here.
    // The sidebar's nav items carry a count badge, so this button's accessible
    // name is "Profiles 0", not "Profiles" — match on the prefix instead.
    await page.getByRole("button", { name: /^Profiles/ }).click();
    await page.getByPlaceholder("New profile name").fill("Replay");
    await page.getByRole("button", { name: "New profile", exact: true }).click();
    await expect(page.getByRole("button", { name: "Replay", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Home", exact: true }).click();

    // Home's Start is the one trigger: it starts the engine in main and hands
    // the capture engine the session, which is where replay takes over. It
    // also hands the screen to the session window (`window-router.ts`) — the
    // base app window (`page`) survives, hidden.
    await page.getByRole("button", { name: "Start session" }).click();

    // Three windows now, all protected: the base app, the widget, and the
    // panel. Confirm the two session windows actually came up, by their own
    // URLs, rather than trust the router silently. The widget proves the
    // session is live (its timer); everything the thread proves is read from
    // the panel's own page, which is where the Thread tab now lives.
    //
    // Not a bare `app.waitForEvent("window", …)` here: both windows are
    // created eagerly at boot (`src/main/index.ts`, "Created first so
    // Playwright's `firstWindow()` … keep meaning the base app"), so the
    // session window's own `window` event already fired before this test
    // started listening for it — well before "Start session" was clicked.
    // Waiting for a fresh event here timed out for exactly that reason. It
    // is simply already attached (hidden until the router shows it), so find
    // it among the app's current windows; the `waitForEvent` stays only as a
    // defensive fallback for an ordering this test does not rely on.
    const sessionPage =
      app.windows().find((p) => p.url().includes("surface=widget")) ??
      (await app.waitForEvent("window", { predicate: (p) => p.url().includes("surface=widget") }));
    await sessionPage.waitForLoadState("domcontentloaded");
    // The collapsed bar and its running timer are what prove the widget
    // window came up.
    await expect(sessionPage.getByTestId("widget")).toHaveAttribute("data-state", "collapsed");
    await expect(sessionPage.getByTestId("widget-timer")).toBeVisible();

    const panelPage =
      app.windows().find((p) => p.url().includes("surface=panel")) ??
      (await app.waitForEvent("window", { predicate: (p) => p.url().includes("surface=panel") }));
    await panelPage.waitForLoadState("domcontentloaded");
    await expect(panelPage.getByTestId("panel")).toBeVisible();

    // The measurement that used to sit here is deliberately gone rather than
    // repaired. It proved the widget did not swallow the panel's slot inside
    // one shared window — a real defect that shipped once. There is no shared
    // window and no slot any more: each surface owns a window the other
    // cannot take space from, so the failure it guarded is now structurally
    // impossible rather than merely absent.

    // The run id main assigned, taken before anything is unmounted. Main mints
    // a fresh one on every `TranscriptionService.start`, so this is what tells
    // "capture was never interrupted" apart from "the engine stopped and
    // restarted on remount" — a restart would replay the fixture from frame 0
    // and produce an identical-looking bubble.
    await expect.poll(() => readEngineRunId(page), { timeout: 30_000 }).not.toBeNull();
    const engineRunId = await readEngineRunId(page);

    // The panel's own tabs, which is what a tab switch means now that the base
    // app has no Overlay tab: only the selected tab's body is rendered
    // (`features/panel/panel.tsx`), so leaving Thread unmounts the whole
    // thread and the engine status line with it. The Ask Yui tab carries a
    // count badge, so its accessible name is "Ask Yui 0" — match the prefix.
    const answersTab = panelPage.getByRole("tab", { name: /^Ask Yui/ });
    const threadTab = panelPage.getByRole("tab", { name: "Thread" });

    // Exit criterion 2, first half: leave the tab immediately, while the
    // fixture is still playing. The capture pipeline lives outside React (spec
    // §9), so unmounting the whole thread must not interrupt it — the audio
    // spoken *while the Thread tab was not mounted* has to end up in the
    // thread all the same.
    await answersTab.click();
    await threadTab.click();

    const status = panelPage.getByTestId("engine-status");
    await expect(status).toHaveAttribute("data-status", "ready", { timeout: 120_000 });

    // Exit criterion 1: the fixture's words, in a `them` bubble, transcribed by
    // the real child process.
    const them = panelPage.locator('[data-speaker="them"]');
    await expect(them.first()).toBeVisible({ timeout: 120_000 });
    await expect(them.first()).toHaveText(EXPECTED_TEXT);

    // The Ask cutoff, brokered across the two session windows (spec §7). This
    // is the one place that round trip runs for real: the call is made in the
    // panel window, where the composer lives and where there is no capture
    // engine at all, and the cutoff can only come back from the widget
    // window's live rigs, through main. A cutoff frozen locally here — the
    // regression this replaced — would be `null`, and `ask-session.ts` would
    // skip its barrier for every Ask of the session.
    const liveCutoff = await brokerCaptureCutoff(panelPage);
    expect(liveCutoff).not.toBeNull();
    // Real frames from the replay run, not a placeholder: the fixture plays on
    // the system channel, and by now it has been transcribed.
    expect(liveCutoff?.lastFrameIndexByChannel.system).toBeGreaterThan(0);

    // The pid to watch: whichever sherpa-onnx server appeared since launch.
    // Exactly one should have, and asserting that is what keeps this from
    // silently watching an unrelated process.
    const spawned = sherpaPids().filter((pid) => !sherpaPidsBefore.has(pid));
    expect(spawned).toHaveLength(1);
    const enginePid = spawned[0]!;
    expect(isAlive(enginePid)).toBe(true);

    // Exit criterion 2, second half: an already-rendered bubble survives the
    // same round trip, and so does the engine's own state.
    await answersTab.click();
    await expect(them).toHaveCount(0); // the thread really was unmounted
    await threadTab.click();
    await expect(them.first()).toBeVisible();
    await expect(them.first()).toHaveText(EXPECTED_TEXT);
    await expect(status).toHaveAttribute("data-status", "ready");
    // Still the same run, across both switches: capture was never stopped and
    // restarted behind the identical-looking UI.
    expect(await readEngineRunId(page)).toBe(engineRunId);

    // Exit criterion 3: closing the session reaps the child. The widget's Stop
    // is the one control that closes a session now — scoped to the widget
    // because the panel below it repeats other control names. The rail comes
    // up slim, which has no Stop, so it is expanded first.
    const rail = sessionPage.getByTestId("widget");
    await rail.getByRole("button", { name: "Expand" }).click();
    await rail.getByRole("button", { name: /^Stop/ }).click();
    await expect.poll(() => isAlive(enginePid), { timeout: 30_000 }).toBe(false);

    // With the session closed there is nothing left to freeze, and the broker
    // says so instead of waiting on a window that owns no run — the same
    // `null` an Ask outside a session has always sent, which is what makes it
    // safe for the barrier to be skipped on it.
    expect(await brokerCaptureCutoff(panelPage)).toBeNull();
  } finally {
    await app.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
});

/**
 * The engine run id main currently holds — `null` before it has started one,
 * and a brand-new value after any restart (`TranscriptionService.start` mints
 * it with `randomBytes`).
 */
function readEngineRunId(page: Page): Promise<string | null> {
  return page.evaluate(async () => {
    const api = (window as unknown as { api: DesktopApi }).api;
    return (await api.transcription.getState()).engineRunId;
  });
}

/**
 * The cutoff main brokers for an Ask activated in this window — `null`
 * whenever there is honestly nothing to freeze. Called on the *panel* page on
 * purpose: that window runs no capture engine, so anything but `null` had to
 * come from the widget window's own live rigs by way of main.
 */
function brokerCaptureCutoff(page: Page): Promise<CaptureCutoff | null> {
  return page.evaluate(() => {
    const api = (window as unknown as { api: DesktopApi }).api;
    return api.ask.requestCaptureCutoff();
  });
}

/** Signal 0 asks the kernel whether the pid exists, without touching it. */
/** Every running `sherpa-onnx-offline-websocket-server`, by pid. */
function sherpaPids(): number[] {
  try {
    return execFileSync("pgrep", ["-f", "sherpa-onnx-offline-websocket-server"], {
      encoding: "utf8",
    })
      .split("\n")
      .map((line) => Number(line.trim()))
      .filter((pid) => Number.isInteger(pid) && pid > 0);
  } catch {
    // `pgrep` exits 1 when nothing matches, which is not an error here.
    return [];
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
