import { join } from "node:path";
import { bootstrapDefaultProfiles } from "@invisible-assistant/overlay-core/bootstrap";
import { app, safeStorage, shell, BrowserWindow } from "electron";
import { electronApp, optimizer, is } from "@electron-toolkit/utils";
import type { Locale } from "@invisible-assistant/i18n";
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
import { registerSettingsIpc } from "./ipc/settings.ipc";
import { registerShortcutsIpc } from "./ipc/shortcuts.ipc";
import { registerThreadIpc } from "./ipc/thread.ipc";
import { registerOverlayWindow, type OverlayWindow } from "./overlay/overlay-window";
import { OverlayWindowStateStore } from "./overlay/overlay-window-state";
import { resolveDefaultShortcuts } from "./shortcuts/default-shortcuts";
import { registerGlobalShortcuts, type ShortcutHandlers } from "./shortcuts/global-shortcuts";
import { readScreenshotAsDataUrl, resolveScreenshotsRoot } from "./thread/screenshot-store";
import { createSessionEventLog, resolveSessionEventLogPath } from "./thread/session-event-log";
import { createTray, type AppTray } from "./tray";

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
  //
  // `isSessionActive` is the Phase 8/9 "lock the editor during a live
  // session" seam (D30) — there is no session concept yet, so this always
  // reports unlocked. Whichever phase starts a real session should replace
  // this one line with a real check, not touch profiles.ipc.ts itself.
  const profilesRoot = join(userData, "profiles");
  await bootstrapDefaultProfiles(profilesRoot);
  registerProfilesIpc({ profilesRoot, isSessionActive: () => false });

  // docs/execution-plan.md Phase 7: the live session thread. There is no
  // real session lifecycle yet (Phase 9) — `eventLog` is one fixed,
  // placeholder file under userData, not a per-session folder; see
  // src/main/thread/session-event-log.ts's own doc comment and
  // docs/progress.md's Phase 7 entry.
  const screenshotsRoot = resolveScreenshotsRoot(userData);
  const eventLog = createSessionEventLog(resolveSessionEventLogPath(userData));
  const threadIpc = registerThreadIpc({
    eventLog,
    screenshotsRoot,
    getCaptureDisplayId: () => settings.get().captureDisplayId,
  });

  // docs/execution-plan.md Phase 8: reasoning end to end. `safeStorage` is
  // the real Electron module here — the only place this build ever
  // constructs a `CredentialsStore` with it; every unit test injects a fake
  // `SafeStorageLike` instead (`credentials-store.test.ts`), and the real
  // round trip is proven by `e2e/credentials-safe-storage.spec.ts`.
  const credentialsStore = new CredentialsStore(join(userData, "credentials.json"), safeStorage);
  registerCredentialsIpc(credentialsStore);

  // `localReasoningAvailable` is always `false` in this build — Phase 11
  // (local Whisper/llama) has not been built yet, so every confidential
  // profile's cloud-reasoning attempt is refused, honestly, right now (N6/D13;
  // see `docs/progress.md`'s Phase 8 entry). This is the one place that
  // constant is set — `reasoning-provider.ts`/`reasoning-session.ts` both take
  // it as a real parameter so Phase 11 only has to change this one value.
  registerAskIpc({
    askSessionDeps: {
      profilesRoot,
      eventLog,
      resolveProvider: (profile) =>
        resolveReasoningProvider(profile, {
          credentialsStore,
          profilesRoot,
          globalReasoningMode: settings.get().reasoningMode,
          localReasoningAvailable: false,
        }),
      readScreenshotAsDataUrl: (imageRef: string) =>
        readScreenshotAsDataUrl(screenshotsRoot, imageRef),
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
    // There is no session-start flow yet (Phase 8/9 builds it), so this
    // action is scoped to screenshot-capture only for now.
    //
    // *** PHASE 8/9 SEAM: whichever phase adds session-start should branch
    // right here. *** If no session is currently active (home screen
    // showing), start a session instead of capturing; if a session is
    // active, keep calling `threadIpc.captureScreenshot()` exactly as below.
    // Nothing else in this file, `thread.ipc.ts`, or the renderer needs to
    // change for that branch to land.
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
  app.on("will-quit", () => shortcuts.unregisterAll());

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
