import { join } from "node:path";
import { bootstrapDefaultProfiles } from "@invisible-assistant/overlay-core/bootstrap";
import type { DigestRunOutcome } from "@invisible-assistant/overlay-core/digest";
import { app, safeStorage, shell, BrowserWindow } from "electron";
import { electronApp, optimizer, is } from "@electron-toolkit/utils";
import type { Locale } from "@invisible-assistant/i18n";
import { IPC_CHANNELS } from "@shared/types";
import icon from "../../resources/icon.png?asset";
import { CredentialsStore } from "./ai/credentials-store";
import { resolveReasoningProvider } from "./ai/reasoning-provider";
import { registerDisplayMediaHandler } from "./capture/display-media-handler";
import {
  mergeDisableFeaturesSwitch,
  resolveDisabledChromiumFeatures,
} from "./capture/system-audio-strategy";
import { SettingsStore } from "./infrastructure/settings-store";
import { registerAppIpc } from "./ipc/app.ipc";
import { registerAskIpc } from "./ipc/ask.ipc";
import { registerCaptureIpc } from "./ipc/capture.ipc";
import { registerCredentialsIpc } from "./ipc/credentials.ipc";
import { registerOverlayIpc } from "./ipc/overlay.ipc";
import { registerPermissionsIpc } from "./ipc/permissions.ipc";
import { registerProfilesIpc } from "./ipc/profiles.ipc";
import { registerSessionIpc } from "./ipc/session.ipc";
import { registerSettingsIpc } from "./ipc/settings.ipc";
import { registerShortcutsIpc } from "./ipc/shortcuts.ipc";
import { registerThreadIpc } from "./ipc/thread.ipc";
import { registerTranscriptionIpc } from "./ipc/transcription.ipc";
import { registerOverlayWindow, type OverlayWindow } from "./overlay/overlay-window";
import { OverlayWindowStateStore } from "./overlay/overlay-window-state";
import { SessionManager, sessionSettingsFrom } from "./session/session-manager";
import { resolveDefaultShortcuts } from "./shortcuts/default-shortcuts";
import { registerGlobalShortcuts, type ShortcutHandlers } from "./shortcuts/global-shortcuts";
import { readScreenshotAsDataUrl } from "./thread/screenshot-store";
import { loadReplayFixtures } from "./transcription/replay-fixtures";
import { DEFAULT_WHISPER_MODEL_ID } from "./transcription/runtime-locator";
import { TranscriptionService } from "./transcription/transcription-service";
import { createTray, type AppTray } from "./tray";

/** main -> every window, for the two subsystems (Phase 9's digest events) that broadcast without owning their own `register*Ipc` broadcast helper — see `SessionManager`'s construction below for why. */
function broadcastToAllWindows(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(channel, payload);
  }
}

// Namespaces the app's data directory, the Windows taskbar grouping, and —
// via the built app's Info.plist `CFBundleIdentifier` — what macOS keys TCC
// (Screen Recording/Microphone) permission entries on. Must match `appId` in
// electron-builder.yml.
const APP_ID = "com.invisibleassistant.desktop";

let tray: AppTray | null = null;
let quitting = false;

// ADR-0011: keep macOS system audio under the Screen Recording permission by
// opting out of Chromium's CoreAudio Tap loopback. Chromium features are fixed
// once the app is ready, so this has to run here at module load — before
// `app.whenReady()` below — not inside `bootstrap()`. The decision itself is
// data in `capture/system-audio-strategy.ts`, unit-tested there.
const disableFeatures = mergeDisableFeaturesSwitch(
  app.commandLine.getSwitchValue("disable-features"),
  resolveDisabledChromiumFeatures(process.platform),
);
if (disableFeatures !== null) app.commandLine.appendSwitch("disable-features", disableFeatures);

// Spec §4 "Single instance": one capture owner, one runtime child. A second
// launch exits immediately; the first brings its window forward without
// touching the session. The lock is keyed on `userData`, which every Playwright
// suite overrides with its own `--user-data-dir`, so e2e runs never collide.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on("second-instance", () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window) window.showInactive();
  });
}

/**
 * How the overlay window gets its content. Normally the real renderer (dev
 * server URL or the built `index.html`, exactly as Phase 1 loaded it) — with
 * one test-only branch for the Phase 2 acceptance harness
 * (`e2e/overlay-acceptance/`), gated on an env var that is never set in any
 * normal run, dev or packaged: `OVERLAY_ACCEPTANCE_MARKER_COLOR` paints the
 * window edge-to-edge with a single solid, caller-chosen colour instead of
 * the app UI, so a separate-process `desktopCapturer` capture has an
 * unambiguous, deterministic thing to look for. This is a test fixture, not
 * a feature — it never reads real app state and never appears unless that
 * exact env var is present.
 */
function loadOverlayRenderer(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(({ url }) => {
    // Never open an external URL inside the app's own window.
    void shell.openExternal(url);
    return { action: "deny" };
  });

  const acceptanceMarkerColor = process.env["OVERLAY_ACCEPTANCE_MARKER_COLOR"];
  if (acceptanceMarkerColor) {
    const html = `<body style="margin:0;width:100vw;height:100vh;background:${encodeURIComponent(acceptanceMarkerColor)}"></body>`;
    void window.loadURL(`data:text/html,${html}`);
    return;
  }

  if (is.dev && process.env["ELECTRON_RENDERER_URL"]) {
    void window.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    void window.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

/**
 * Composition root. Everything the app depends on is constructed here and
 * passed down explicitly. Each subsystem is exactly one `register*(…)` call —
 * see `general-knowledge/desktop/main-process-architecture.md`, the pattern
 * this file follows — so a new subsystem (permissions, shortcuts, capture…in
 * later phases) is a new module and one more line here, not a change to this
 * function's shape.
 */
async function bootstrap(): Promise<void> {
  const userData = app.getPath("userData");

  // The one place `process.platform` is read to resolve a shortcut default —
  // everything downstream (SettingsStore's fallback, the initial
  // registration) takes the resolved ShortcutSettings as data, never the
  // platform itself. See src/main/shortcuts/default-shortcuts.ts.
  const defaultShortcuts = resolveDefaultShortcuts(process.platform);

  const settings = new SettingsStore(join(userData, "settings.json"), defaultShortcuts);
  const overlayWindowState = new OverlayWindowStateStore(join(userData, "overlay-window.json"));

  registerAppIpc();
  // Any settings change — from the renderer or from the tray itself — redraws
  // the native menu, so the two can never show different languages.
  const { apply } = registerSettingsIpc(settings, { onChanged: () => tray?.refresh() });

  // docs/execution-plan.md Phase 4: permissions and capture. Neither needs a
  // live window injected — both are static Electron modules
  // (`systemPreferences`/`desktopCapturer`/`shell`/`screen`), unlike overlay/
  // shortcuts which act on the one live `OverlayWindow`.
  registerPermissionsIpc();
  registerCaptureIpc();

  // docs/execution-plan.md Phase 6: profiles and the payload contract. A new
  // subfolder under userData, following the exact pattern SettingsStore/
  // OverlayWindowStateStore already use for their own files. Bootstrap is
  // idempotent (a profile already on disk is left untouched) and awaited
  // here — both default profiles are tiny and only ever written once, so
  // there is no reason for the window to appear before they exist.
  const profilesRoot = join(userData, "profiles");
  await bootstrapDefaultProfiles(profilesRoot);

  // docs/execution-plan.md Phase 8: reasoning end to end. `safeStorage` is
  // the real Electron module here — the only place this build ever
  // constructs a `CredentialsStore` with it; every unit test injects a fake
  // `SafeStorageLike` instead (`credentials-store.test.ts`), and the real
  // round trip is proven by `e2e/credentials-safe-storage.spec.ts`. Moved
  // ahead of Phase 9's SessionManager below so its own `resolveProvider`
  // can reuse `resolveReasoningProvider` exactly as Ask does — no separate
  // credential/provider wiring for the digest.
  const credentialsStore = new CredentialsStore(join(userData, "credentials.json"), safeStorage);
  registerCredentialsIpc(credentialsStore);

  // `localReasoningAvailable` is always `false` in this build — Phase 11
  // (local Whisper/llama) has not been built yet, so every confidential
  // profile's cloud-reasoning attempt is refused, honestly, right now (N6/D13;
  // see `docs/progress.md`'s Phase 8 entry). This is the one place that
  // constant is set — `reasoning-provider.ts`/`reasoning-session.ts` both take
  // it as a real parameter so Phase 11 only has to change this one value.
  // Digest (Phase 9) reuses this exact same function — see `SessionManager`'s
  // `resolveProvider` below — so a confidential profile's digest is refused
  // by the identical gate, for the identical reason, with no second check.
  const resolveProvider = (profile: {
    slug: string;
    confidential: boolean;
    model?: string | null;
  }) =>
    resolveReasoningProvider(profile, {
      credentialsStore,
      profilesRoot,
      globalReasoningMode: settings.get().reasoningMode,
      localReasoningAvailable: false,
    });

  // docs/execution-plan.md Phase 9: session = folder, and the post-session
  // digest loop (D17/D24/D26). Replaces Phase 7/8's single fixed placeholder
  // event log and screenshots directory — every session now gets its own
  // real, closeable folder under `sessionsRoot`; see `docs/progress.md`'s
  // Phase 9 entry for the full account of what "close a session" means in
  // this build (an explicit Overlay-tab action — there is still no real
  // live-capture-driven lifecycle).
  //
  // `onDigestStarted`/`onDigestFinished` broadcast to every window directly
  // here (not inside `session.ipc.ts`) because they must be supplied at
  // *construction* time, before `registerSessionIpc` ever runs — see
  // `session.ipc.ts`'s own doc comment for the full reasoning.
  const sessionsRoot = join(userData, "sessions");
  const sessionManager = new SessionManager({
    sessionsRoot,
    profilesRoot,
    resolveProvider,
    defaultSettings: () => sessionSettingsFrom(settings.get()),
    onDigestStarted: (sessionId) => {
      broadcastToAllWindows(IPC_CHANNELS.sessionDigestStarted, sessionId);
    },
    onDigestFinished: (sessionId, outcome: DigestRunOutcome) => {
      broadcastToAllWindows(IPC_CHANNELS.sessionDigestFinished, { sessionId, outcome });
    },
  });
  // `registerSessionIpc` is deliberately *not* called here: its `onStarted`/
  // `onClosing` hooks need the transcription service (which in turn needs
  // `threadIpc`) and the Ask subsystem's `abortAll`. See its call below, after
  // all three exist.

  // Resume on next launch (Phase 9's own testable startup behaviour): any
  // session left `pending` below the attempt cap (D24) — e.g. the app was
  // killed mid-digest last time — is resumed here, detached, exactly like a
  // fresh close would fire it. Never awaited: a slow/never-resolving digest
  // here must not delay the window appearing.
  void sessionManager.resumePendingDigests();

  // docs/execution-plan.md Phase 6 (D30): the profile editor is locked while
  // a session is running — now backed by the real SessionManager instead of
  // the Phase 8 placeholder that always reported unlocked.
  registerProfilesIpc({ profilesRoot, isSessionActive: () => sessionManager.isSessionActive() });

  // docs/execution-plan.md Phase 7: the live session thread — now backed by
  // the current session's own real event log/screenshots folder (via
  // `sessionManager`) instead of Phase 7's single fixed placeholder file.
  const threadIpc = registerThreadIpc({
    eventLog: sessionManager.eventLog,
    getScreenshotsRoot: () => sessionManager.getScreenshotsRoot(),
    getCaptureDisplayId: () => settings.get().captureDisplayId,
  });

  // docs/specs/2026-09-04-live-transcription-pipeline-design.md: the live
  // transcription engine. It owns no window and no session of its own — it
  // reads the current session id from `sessionManager`, appends the speech
  // events it produces through the thread's existing broadcast seam
  // (`appendAndBroadcast`, so speech reaches the renderer on
  // `thread:event-appended` like every other event), and reports its own state
  // through the IPC surface constructed right after it. Referencing
  // `transcriptionIpc` from `onStateChanged` before its declaration is safe:
  // the callback only ever runs later, once `start()` has been called.
  const transcriptionService = new TranscriptionService({
    userData,
    modelId: DEFAULT_WHISPER_MODEL_ID,
    getCurrentSessionId: () => sessionManager.getCurrentSessionId(),
    appendAndBroadcast: (event) => threadIpc.appendAndBroadcast(event),
    onStateChanged: (state) => transcriptionIpc.broadcastState(state),
  });
  const transcriptionIpc = registerTranscriptionIpc({
    service: transcriptionService,
    getReplayFixtures: () => loadReplayFixtures(process.env),
  });

  // Ask, now also the owner of the cutoff protocol (spec §7): it broadcasts
  // the flush the renderer's frozen cutoff asks for, waits a bounded time for
  // the engine's barrier, and asks the person what to do when the context is
  // still incomplete. Registered before `registerSessionIpc` below because
  // that subsystem's `onClosing` needs `abortAll` — session close cancels
  // preparation and any in-flight ask.
  const askIpc = registerAskIpc({
    askSessionDeps: {
      profilesRoot,
      eventLog: sessionManager.eventLog,
      resolveProvider,
      readScreenshotAsDataUrl: (imageRef: string) => {
        const screenshotsRoot = sessionManager.getScreenshotsRoot();
        return screenshotsRoot
          ? readScreenshotAsDataUrl(screenshotsRoot, imageRef)
          : Promise.resolve(null);
      },
    },
    transcription: {
      ipc: transcriptionIpc,
      service: transcriptionService,
      getCurrentSessionId: () => sessionManager.getCurrentSessionId(),
    },
  });

  // Session lifecycle (Phase 9), now also the engine's start/stop trigger
  // (spec §7): starting a session starts the engine without waiting for
  // Whisper, and closing one aborts every in-flight ask and then invalidates
  // the run before the durable close, so no in-flight result can land in a
  // session that is already closed.
  registerSessionIpc({
    sessionsRoot,
    sessionManager,
    onStarted: (sessionId) => {
      transcriptionService.start(sessionId);
    },
    onClosing: () => {
      askIpc.abortAll();
      return transcriptionService.stop();
    },
  });

  // Windows-only real system-audio path (`capture/system-audio-strategy.ts`):
  // registers `setDisplayMediaRequestHandler` so the renderer's standard
  // `getDisplayMedia({audio:true,...})` resolves to real loopback audio. A
  // no-op to register on any other platform, so it is simply never called
  // there rather than registered-then-ignored.
  if (process.platform === "win32") {
    registerDisplayMediaHandler(() => settings.get().captureDisplayId);
  }

  // docs/execution-plan.md Phase 2: the protected overlay is now this app's
  // primary window, not a second window alongside the Phase 1 shell — see
  // docs/progress.md's Phase 2 entry for the reasoning.
  const overlay: OverlayWindow = registerOverlayWindow({
    preloadPath: join(__dirname, "../preload/index.js"),
    store: overlayWindowState,
    ...(process.platform === "linux" ? { icon } : {}),
    loadRenderer: loadOverlayRenderer,
    isQuitting: () => quitting,
  });
  const overlayIpc = registerOverlayIpc(overlay);

  // docs/execution-plan.md Phase 3: the global shortcut subsystem. Move
  // actions and toggle-visibility call straight into the live OverlayWindow;
  // toggle-click-through goes through `overlayIpc.setClickThrough` rather
  // than `overlay.setClickThrough` directly so a shortcut-driven toggle
  // broadcasts to every window's indicator exactly like an IPC-driven one
  // does — one call site for "change it and tell the renderer," reused by
  // both triggers.
  const shortcutHandlers: ShortcutHandlers = {
    moveOverlayUp: () => overlay.moveBy("up"),
    moveOverlayDown: () => overlay.moveBy("down"),
    moveOverlayLeft: () => overlay.moveBy("left"),
    moveOverlayRight: () => overlay.moveBy("right"),
    toggleVisibility: () => (overlay.window.isVisible() ? overlay.hide() : overlay.restore()),
    toggleClickThrough: () => {
      overlayIpc.setClickThrough(!overlay.clickThroughEnabled);
    },
    // docs/execution-plan.md Phase 7 / `09-reimplementation-reference.md` §8:
    // Cmd/Ctrl+Enter is documented as dual-purpose — "starts a session from
    // the home screen, or captures a manual screenshot during a session."
    // Phase 9 adds a real session-start trigger, but deliberately as an
    // explicit UI action in the Overlay tab (`SessionControls`,
    // alongside the manual-screenshot button) rather than by branching this
    // global shortcut — see docs/progress.md's Phase 9 entry for the full
    // reasoning (a keyboard shortcut with no profile picker cannot express
    // "start a session for which profile"). This action stays scoped to
    // screenshot-capture only; a future phase wiring a real live pipeline
    // may still want to revisit this seam then.
    captureScreenshot: () => {
      void threadIpc.captureScreenshot();
    },
    previousAnswer: () => threadIpc.navigate("previous-answer"),
    nextAnswer: () => threadIpc.navigate("next-answer"),
    scrollThreadUp: () => threadIpc.navigate("scroll-up"),
    scrollThreadDown: () => threadIpc.navigate("scroll-down"),
  };
  const shortcuts = registerGlobalShortcuts({
    getShortcuts: () => settings.get().shortcuts,
    handlers: shortcutHandlers,
  });
  registerShortcutsIpc({ store: settings, shortcuts });

  // Defensive re-registration: covers the overlay window (the one window
  // that can suspend shortcuts, via the Settings editor's record flow) being
  // destroyed while shortcuts happen to be suspended, without depending on
  // the renderer's own `shortcuts:resume` cleanup having run first. `apply()`
  // is idempotent and cheap, so this needs no separate code path from the
  // editor's own explicit suspend/resume.
  overlay.window.on("closed", () => shortcuts.apply());
  // Spec §4 "App quit is coordinated": the Whisper child must be reaped before
  // the app process goes away, or it survives as an orphan holding its port.
  // The first `will-quit` is therefore deferred — `stop({ awaitChild: true })`
  // waits for the child's exit within its own grace — and the guard flag lets
  // the second `will-quit` through unchanged.
  //
  // `setImmediate` is load-bearing, not decoration: with no run to stop, the
  // promise settles in a microtask, still inside the `will-quit` dispatch that
  // just called `preventDefault()`, and Electron ignores an `app.quit()` issued
  // there — the app then hangs half-quit, windowless and unquittable (caught by
  // `e2e/app.spec.ts`, whose teardown quits the app). Re-quitting on the next
  // event-loop turn, once the cancelled shutdown has unwound, always fires.
  let quitCoordinated = false;
  app.on("will-quit", (event) => {
    shortcuts.unregisterAll();
    if (quitCoordinated) return;
    event.preventDefault();
    quitCoordinated = true;
    void transcriptionService
      .stop({ awaitChild: true })
      .finally(() => setImmediate(() => app.quit()));
  });

  tray = createTray({
    window: overlay.window,
    getSettings: () => settings.get(),
    onLocaleChange: (locale: Locale) => apply({ locale }),
    onQuit: () => app.quit(),
  });

  app.on("activate", () => {
    // Clicking the Dock/taskbar icon is a deliberate request to bring the app
    // forward (same as the tray's own "Show" item) — unlike the overlay's own
    // hide()/restore() (used during a live session), stealing focus here is
    // exactly what the user asked for.
    if (BrowserWindow.getAllWindows().length === 0) void bootstrap();
    else overlay.window.show();
  });

  app.on("before-quit", () => {
    quitting = true;
  });
}

void app.whenReady().then(() => {
  electronApp.setAppUserModelId(APP_ID);

  // F12 toggles DevTools in dev; Cmd/Ctrl+R is ignored in production.
  app.on("browser-window-created", (_event, window) => optimizer.watchWindowShortcuts(window));

  void bootstrap();
});

app.on("window-all-closed", () => {
  // The window only hides, so this fires on real teardown. macOS apps
  // conventionally stay resident until the user quits explicitly.
  if (process.platform !== "darwin") app.quit();
});
