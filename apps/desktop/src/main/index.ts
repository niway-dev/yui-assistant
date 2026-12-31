import electronUpdater from "electron-updater";
import { randomUUID } from "node:crypto";
import { release } from "node:os";
import { join } from "node:path";
import {
  bootstrapDefaultProfiles,
  DEFAULT_PROFILE_SEEDS,
} from "@invisible-assistant/overlay-core/bootstrap";
import { migrateLegacySeedInstructions } from "@invisible-assistant/overlay-core/profile-migration";
import type { DigestRunOutcome } from "@invisible-assistant/overlay-core/digest";
import {
  app,
  dialog,
  ipcMain,
  powerMonitor,
  safeStorage,
  screen,
  shell,
  systemPreferences,
  BrowserWindow,
} from "electron";
import { electronApp, optimizer, is } from "@electron-toolkit/utils";
import type { Locale } from "@invisible-assistant/i18n";
import {
  IPC_CHANNELS,
  callAudioMs,
  llmCatalogEntry,
  sessionKindOf,
  SESSION_ENDED_CARD_MS,
  type AppSurface,
  type AnswerPreferences,
} from "@shared/types";
import icon from "../../resources/icon.png?asset";
import { CredentialsStore } from "./ai/credentials-store";
import {
  computeLocalReasoningAvailable,
  localModelIdFor,
  resolveReasoningProvider,
} from "./ai/reasoning-provider";
import { registerDisplayMediaHandler } from "./capture/display-media-handler";
import {
  mergeDisableFeaturesSwitch,
  resolveDisabledChromiumFeatures,
} from "./capture/system-audio-strategy";
import { resolvePinnedUserDataPath } from "./infrastructure/pinned-user-data";
import { registerPressAndHoldOff } from "./infrastructure/press-and-hold";
import { quitWithDevParent } from "./infrastructure/quit-with-dev-parent";
import { SettingsStore } from "./infrastructure/settings-store";
import { createElectronBrowserSignIn } from "./account/electron-browser-sign-in";
import { createDeepLinkRouter } from "./account/deep-link-router";
import type { AccountService } from "./account/account-service";
import {
  KeychainSessionStore,
  NO_SESSION_STORE,
  removeLegacySharedSession,
  removeLegacySimulatedAccount,
  sessionFileName,
} from "./account/session-store";
import { resolveWebOrigin } from "./account/web-origin";
import { YuiAccountAdapter } from "./account/yui-account-adapter";
import { registerAccountIpc } from "./ipc/account.ipc";
import { registerFreeSessionsIpc } from "./ipc/free-sessions.ipc";
import { registerAppIpc } from "./ipc/app.ipc";
import { registerNoticesIpc } from "./ipc/notices.ipc";
import { registerUpdatesIpc } from "./ipc/updates.ipc";
import { createAutoUpdater } from "./updater/auto-updater";
import { FreeSessionsService } from "./free-sessions/free-sessions-service";
import { FreeSessionsLedgerStore } from "./free-sessions/ledger-store";
import { registerAskIpc } from "./ipc/ask.ipc";
import { registerRecapIpc } from "./ipc/recap.ipc";
import { registerAskCutoffIpc } from "./ipc/ask-cutoff.ipc";
import { registerCallAudioIpc } from "./ipc/call-audio.ipc";
import { createCallAudioStore } from "./call-audio/call-audio-store";
import { registerSessionAutoClose } from "./session/auto-close";
import { registerCaptureIpc } from "./ipc/capture.ipc";
import { createSessionDisplay, effectiveCaptureDisplayId } from "./capture/session-display";
import { registerCredentialsIpc } from "./ipc/credentials.ipc";
import { registerLlmModelsIpc } from "./ipc/llm-models.ipc";
import { registerLogIpc } from "./ipc/log.ipc";
import { registerMainWindowIpc } from "./ipc/main-window.ipc";
import { registerOverlayIpc } from "./ipc/overlay.ipc";
import { SessionChecklistStore } from "./checklist/session-checklist-store";
import { registerChecklistIpc } from "./ipc/checklist.ipc";
import { registerPanelIpc } from "./ipc/panel.ipc";
import { registerRailPopoverIpc } from "./ipc/rail-popover.ipc";
import { shouldEnableContentProtection } from "./overlay/content-protection-gate";
import { canHideFromCapture } from "./overlay/capture-visibility";
import { registerPermissionsIpc } from "./ipc/permissions.ipc";
import { buildCallRecapProviderResolver } from "./call-recap/call-recap-provider";
import { CallRecapRunner } from "./call-recap/call-recap-runner";
import { registerCallRecapIpc } from "./ipc/call-recap.ipc";
import { registerMeetingsIpc } from "./ipc/meetings.ipc";
import { registerScriptsIpc } from "./ipc/scripts.ipc";
import { registerSyncIpc } from "./ipc/sync.ipc";
import { createScriptsSyncAdapter } from "./sync/scripts-sync-adapter";
import { SyncEngine } from "./sync/sync-engine";
import { SyncStateStore } from "./sync/sync-state-store";
import { registerSessionReviewIpc } from "./ipc/session-review.ipc";
import { registerSessionSpeakersIpc } from "./ipc/session-speakers.ipc";
import { registerProfilesIpc } from "./ipc/profiles.ipc";
import { registerSessionIpc } from "./ipc/session.ipc";
import { registerSessionWindowIpc } from "./ipc/session-window.ipc";
import { registerSettingsIpc } from "./ipc/settings.ipc";
import { registerShortcutsIpc } from "./ipc/shortcuts.ipc";
import { registerThreadIpc } from "./ipc/thread.ipc";
import { registerPowerEvents } from "./ipc/power-events";
import { registerTranscriptionIpc } from "./ipc/transcription.ipc";
import { registerTranscriptionModelIpc } from "./ipc/transcription-model.ipc";
import { registerDiarizationModelIpc } from "./ipc/diarization-model.ipc";
import {
  diarizationModelPath,
  diarizationModelsInstalled,
} from "./diarization/diarization-download";
import { existingNextVoiceIndex, LiveDiarizer } from "./diarization/live-diarizer";
import { parseDiarizationRedetectRequest, RefinementRunner } from "./diarization/refinement-runner";
import { cleanupOrphanedEngine, engineRecordPath } from "./transcription/engine-record";
import { installLogging } from "./observability/install";
import { log } from "./observability/log";
import { registerLocalReasoning } from "./reasoning/local-reasoning";
import { registerOverlayWindow, type OverlayWindow } from "./overlay/overlay-window";
import { OverlayWindowStateStore } from "./overlay/overlay-window-state";
import {
  buildAskProviderResolver,
  buildDigestProviderResolver,
  buildRecapProviderResolver,
  readStoredSessionSettings,
  SessionManager,
  sessionSettingsFrom,
} from "./session/session-manager";
import { resolveDefaultShortcuts } from "./shortcuts/default-shortcuts";
import { registerGlobalShortcuts, type ShortcutHandlers } from "./shortcuts/global-shortcuts";
import { readScreenshotAsDataUrl } from "./thread/screenshot-store";
import { loadReplayFixtures } from "./transcription/replay-fixtures";
import { LOCAL_TRANSCRIPTION_MODES, transcriptionEngineInstalled } from "./transcription/engines";
import { STOP_DRAIN_MS, TranscriptionService } from "./transcription/transcription-service";
import { createTray, type AppTray } from "./tray";
import { loadRenderer } from "./windows/load-renderer";
import { registerMainWindow } from "./windows/main-window";
import { dockPanelBounds, PANEL_DEFAULT_SIZE, registerPanelWindow } from "./windows/panel-window";
import { createRailController } from "./windows/rail-controller";
import { createRailPopover } from "./windows/rail-popover-controller";
import { createPopoverWindow } from "./windows/rail-popover-window";
import { resolveActiveDisplay, resolveRailBounds } from "./windows/rail-placement";
import { RailPlacementStore } from "./windows/rail-placement-store";
import {
  resolveSessionWindowSize,
  SESSION_WINDOW_FLOOR,
  SESSION_WINDOW_SIZES,
} from "./windows/session-window-layout";
import { createWindowRouter } from "./windows/window-router";

/** main -> every window, for the two subsystems (Phase 9's digest events) that broadcast without owning their own `register*Ipc` broadcast helper — see `SessionManager`'s construction below for why. */
function broadcastToAllWindows(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(channel, payload);
  }
}

/**
 * `bun run dev` runs the stock Electron binary, so macOS shows Electron's icon in
 * the Dock and Cmd+Tab until the app sets its own. A packaged build already
 * carries `build/icon.icns` in its bundle and needs nothing. Re-applied after each
 * `dock.show()`, which can bring back the bundle's icon.
 */
function applyDevDockIcon(): void {
  if (process.platform === "darwin" && !app.isPackaged) app.dock?.setIcon(icon);
}

// The Windows taskbar grouping id, and — via the built app's Info.plist
// `CFBundleIdentifier` — what macOS keys TCC (Screen Recording/Microphone)
// permission entries on. Must match `appId` in electron-builder.yml.
//
// ADR-0028 renames the assistant's *display* name to "Yui" without touching
// this. Changing it would re-key every macOS permission grant as if this
// were a new app, so it stays `com.invisibleassistant.desktop` regardless of
// what `productName` says.
const APP_ID = "com.invisibleassistant.desktop";

/** Focusing the main window re-reads the account at most this often. */
const ACCOUNT_REFRESH_MIN_INTERVAL_MS = 60_000;

// Electron's default `userData` directory follows the app's *display*
// name (see pinned-user-data.ts), which ADR-0028 is about to change. Pin it
// to the fixed path it has always resolved to, before anything below reads
// it — `app.requestSingleInstanceLock()`, a few lines down, is the first
// thing that does, via its lock file.
const pinnedUserData = resolvePinnedUserDataPath(
  app.commandLine.hasSwitch("user-data-dir"),
  app.getPath("appData"),
);
if (pinnedUserData !== null) app.setPath("userData", pinnedUserData);

let tray: AppTray | null = null;
let quitting = false;
/**
 * Set by `bootstrap()` once the window router exists — the same shape as
 * `tray` above, and for the same reason: `second-instance` has to be
 * subscribed at module load (before the app is ready), but what it does is the
 * router's decision, which only exists later.
 */
let activateApp: (() => void) | null = null;

/**
 * `yui://` links (ADR-0059; general-knowledge `auth/desktop-browser-sign-in.md`). macOS emits
 * `open-url` — a cold start by a link included — before the app is ready, long before the account
 * adapter exists, so the router queues links until `bootstrap()` calls `start()`. Windows and Linux
 * deliver the link as a launch argument instead (`process.argv`, `second-instance`). The router never
 * logs a link: it carries a sign-in code. The plugin's own main-process setup is never used (it would
 * take a second single-instance lock and register its own handlers); this file owns the one lock.
 */
let accountService: AccountService | null = null;
const deepLinks = createDeepLinkRouter({
  onSignInCode: (code) => {
    // The browser has focus when the link opens; bring Yui forward once the exchange ends.
    void accountService?.handleCallback(code).finally(() => activateApp?.());
  },
  onIgnored: () => log("debug", "account.deep-link.ignored"),
});
app.on("open-url", (event, url) => {
  event.preventDefault();
  deepLinks.receive(url);
});
deepLinks.receiveArgv(process.argv);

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
  app.on("second-instance", (_event, argv) => {
    // A `yui://auth/callback` link on Windows/Linux arrives as the second
    // launch's argument; macOS uses `open-url` above instead.
    deepLinks.receiveArgv(argv);
    // Through the router, exactly like the Dock/tray path: a second launch
    // brings *the current surface* forward. Reaching for a window directly
    // here would reveal the base app during a session — the one thing the
    // router exists to prevent.
    activateApp?.();
  });
}

/**
 * Resolves once a window has painted enough to be shown. The window router
 * decides *which* window is visible, but it may only decide once both windows
 * can actually be shown — showing one before its first paint is the white
 * flash Electron's own `show: false` + `ready-to-show` pattern exists to
 * avoid.
 */
function whenReadyToShow(window: BrowserWindow): Promise<void> {
  return new Promise((resolve) => window.once("ready-to-show", () => resolve()));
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

  // First thing after `userData` is known, so everything later in boot can
  // log. `bootstrap()` itself re-runs on macOS `activate` once every window
  // has closed, so `installLogging` guards its own one-time work (the
  // sinks, the process-level crash handlers, `before-quit`) behind a
  // module-level flag — see its own doc comment.
  installLogging({
    userData,
    isDev: is.dev,
    appVersion: app.getVersion(),
    app,
  });

  // The one place `process.platform` is read to resolve a shortcut default —
  // everything downstream (SettingsStore's fallback, the initial
  // registration) takes the resolved ShortcutSettings as data, never the
  // platform itself. See src/main/shortcuts/default-shortcuts.ts.
  const defaultShortcuts = resolveDefaultShortcuts(process.platform);

  const settings = new SettingsStore(join(userData, "settings.json"), defaultShortcuts);
  const overlayWindowState = new OverlayWindowStateStore(join(userData, "overlay-window.json"));
  // Its own file, its own defaults: the base app is an ordinary desktop
  // window, so it opens at a desktop-app size rather than the session
  // window's floating-widget one.
  const mainWindowState = new OverlayWindowStateStore(join(userData, "main-window.json"), {
    width: 1240,
    height: 800,
  });
  // Its own file, distinct from the widget's `overlay-window.json` — the
  // panel is its own window with its own persisted bounds now (spec "Two
  // windows, both protected"), so neither window's saved position is lost
  // and there is no shared-file migration to write.
  const panelWindowState = new OverlayWindowStateStore(
    join(userData, "panel-window.json"),
    PANEL_DEFAULT_SIZE,
  );

  // Where the person put the rail, per display, and which display it lives on.
  // Its own file: the widget's bounds file above describes a window main now
  // places itself, so nothing in it is the rail's placement any more.
  const railPlacement = new RailPlacementStore(join(userData, "rail-placement.json"));

  // `router` is declared further down (it needs both windows, which in turn
  // need everything registered between here and there). Referencing it from
  // this callback is safe for the same reason `transcriptionIpc` below is:
  // the callback only ever runs later, when the renderer invokes the channel.
  registerAppIpc({ showBase: () => router.showBase() });
  // Any settings change — from the renderer or from the tray itself — redraws
  // the native menu, so the two can never show different languages.
  const { apply } = registerSettingsIpc(settings, {
    onChanged: () => {
      tray?.refresh();
      // Declared further down, like `router`: only runs after a change.
      transcriptionService.applyLiveCaptionsSetting();
    },
  });

  // docs/execution-plan.md Phase 4: permissions and capture. Neither needs a
  // live window injected — both are static Electron modules
  // (`systemPreferences`/`desktopCapturer`/`shell`/`screen`), unlike overlay/
  // shortcuts which act on the one live `OverlayWindow`.
  registerPermissionsIpc();
  // The widget's display pick for the running session; cleared at start and close.
  const sessionDisplay = createSessionDisplay();
  registerCaptureIpc(sessionDisplay);

  // docs/execution-plan.md Phase 6: profiles and the payload contract. A new
  // subfolder under userData, following the exact pattern SettingsStore/
  // OverlayWindowStateStore already use for their own files. Bootstrap is
  // idempotent (a profile already on disk is left untouched) and awaited
  // here — both default profiles are tiny and only ever written once, so
  // there is no reason for the window to appear before they exist.
  const profilesRoot = join(userData, "profiles");
  const scriptsRoot = join(userData, "scripts");
  const meetingsRoot = join(userData, "meetings");
  const syncStateStore = new SyncStateStore(join(userData, "sync-state.json"));
  // Stable per-Mac id, even while Cloud Sync is off: stamped on every session
  // so another Mac never resumes its pending digest or recap.
  const localDeviceId = syncStateStore.ensureDeviceId(() => randomUUID());
  let syncEngine: SyncEngine | null = null;
  // Deleted default seeds stay deleted: sync tombstones recorded earlier are
  // passed to bootstrap so a removed `interview` or `meeting` never returns.
  await bootstrapDefaultProfiles(profilesRoot, {
    excludedSlugs: syncStateStore.read().deletedSeedSlugs,
  });

  // Spec 2026-09-11 §8: profiles still carrying the old seed verbatim get the
  // new one; edited profiles are never touched. Comparison-based, so it needs
  // no version file and is safe to run on every launch.
  await migrateLegacySeedInstructions(profilesRoot);

  // docs/execution-plan.md Phase 8: reasoning end to end. `safeStorage` is
  // the real Electron module here — the only place this build ever
  // constructs a `CredentialsStore` with it; every unit test injects a fake
  // `SafeStorageLike` instead (`credentials-store.test.ts`), and the real
  // round trip is proven by `e2e/credentials-safe-storage.spec.ts`. Moved
  // ahead of Phase 9's SessionManager below so its own resolver
  // (`resolveProviderForDigest`) can reuse `resolveReasoningProvider`
  // exactly as Ask does — no separate credential/provider wiring for the
  // digest.
  const credentialsStore = new CredentialsStore(join(userData, "credentials.json"), safeStorage);
  registerCredentialsIpc(credentialsStore);

  // `localReasoningAvailable` is computed for real (Phase 11 Task 4) by
  // `computeLocalReasoningAvailable`, judged against the *selected* entry —
  // the LOCAL model in `AppSettings.answers`, chosen in Settings' language-model
  // control (Phase 11 Task 5) exactly the way `transcriptionModelId`
  // already drives the Whisper side: it has been verified AND its weight
  // file sits on disk AND the `llama-server` binary is present. A catalog
  // profile override is checked against its own artifacts, not the default.
  // `reasoning-provider.ts`/`reasoning-session.ts` both take it as a real
  // parameter, so this remains the one place that decides what to pass.
  // Digest (Phase 9) reuses the same `resolveProviderWithAnswers` core — see
  // `resolveProviderForDigest` below — so a confidential profile's digest
  // is refused by the identical gate, for the identical reason, with no
  // second check.
  // `computeLocalReasoningAvailable` runs fresh inside this closure on
  // every Ask and every digest, deliberately — not once at bootstrap and
  // cached — so a model that finishes downloading (or a binary that gets
  // installed) mid-run is picked up on the very next call, with no app
  // restart needed and no stale flag to "optimise" back in later. It is two
  // cheap `stat`-class filesystem checks on the main process thread, not a
  // hazard worth trading away for that.
  //
  // A Settings change to the answer preferences is picked up this same way,
  // but only outside a running session (a digest/recap with no session
  // context, or before any session has started): once a session is running,
  // its own Home choice is frozen at `session:start` and wins over the
  // Settings default for every Ask that session makes (ADR-0015 "Model
  // precedence"). A Settings change made mid-session is only picked up by the
  // next session that starts.
  //
  // I2/N1 (task-5-review.md, task-5-rereview.md): the answer preferences are an
  // explicit parameter here, not something this closure reaches out and
  // grabs — the two call sites below pass genuinely different values, and
  // handing both the *same* closure (which used to read
  // `sessionManager.getCurrentSession()` at call time) let a digest for one
  // session resolve against whichever *other* session happened to be live
  // the moment its digest actually ran, not the digested session's own
  // choice and not the global preference either. See
  // `resolveProviderForAsk`/`resolveProviderForDigest` below for which
  // value each path passes and why.
  const localReasoning = await registerLocalReasoning({ userData });
  const resolveProviderWithAnswers = (
    profile: {
      slug: string;
      confidential: boolean;
      model?: string | null;
      notesTool?: boolean;
    },
    answers: AnswerPreferences,
  ) => {
    // Model precedence, layer 2 (ADR-0015): the caller passes the session's
    // own `answers` or the Settings ones, and `localModelIdFor` reads the
    // local model out of whichever it got. Layer 1, the profile `model:`
    // override, is resolved inside `resolveLocalModelId` (`reasoning-provider.ts`).
    const localModelId = localModelIdFor(answers);
    return resolveReasoningProvider(profile, {
      credentialsStore,
      profilesRoot,
      answers,
      localReasoningAvailable: computeLocalReasoningAvailable(
        userData,
        llmCatalogEntry(profile.model?.trim() ?? "") ?? llmCatalogEntry(localModelId) ?? undefined,
      ),
      // The request-owned port starts and stops the child lazily (ADR-0014).
      localReasoningBaseUrl: null,
      localReasoningPort: localReasoning.port,
    });
  };

  // docs/execution-plan.md Phase 9: session = folder (D26) — declared here,
  // ahead of `resolveProviderForDigest` below, because that resolver's own
  // `getSessionSettings` dependency needs to know where sessions live in
  // order to read the *digested* session's own recorded settings off disk
  // (`readStoredSessionSettings`, `session-manager.ts`) — see that
  // resolver's own comment for why. `sessionManager` itself (which also
  // needs `sessionsRoot`) is still constructed further down, once the
  // digest-started/digest-finished broadcast hooks below are ready.
  const sessionsRoot = join(userData, "sessions");

  /**
   * Two separate builders, not one factory returning two closures —
   * `buildDigestProviderResolver`'s `deps` parameter has no
   * `getCurrentSession` field at all, so the digest resolver cannot be
   * handed one to call even by a future one-line edit inside it. See
   * `buildDigestProviderResolver`'s own doc comment (`session-manager.ts`)
   * for why that distinction is the actual fix for N1/New 1
   * (`task-5-rereview.md`, `task-5-rereview-2.md`) rather than a
   * restatement of it. `sessionManager` is declared further down in this
   * file but safe to reference inside `getCurrentSession` here: that
   * callback only ever runs later, once an Ask is actually in flight — the
   * same forward-reference pattern `panel`/`router` already rely on
   * elsewhere in `bootstrap()`.
   *
   * I1 (`final-review.md`): that guarantee is scoped to edits *inside* each
   * builder — nothing stopped this composition root from handing
   * `resolveProviderForAsk` to `SessionManager`'s `resolveProvider` below
   * and `resolveProviderForDigest` to `registerAskIpc`'s instead, since
   * both used to return the identical structural type and nothing imports
   * this file from a test. `AskProviderResolver`/`DigestProviderResolver`
   * (`session-manager.ts`) close that: each is branded, `SessionManagerDeps.resolveProvider`
   * only accepts the digest brand and `AskSessionDeps.resolveProvider`
   * only the Ask one, so swapping the two constants below is a compile
   * error, not a promise resting on which constant is named which. The two
   * builders' return types now also differ in arity (the digest resolver
   * takes an explicit `sessionId` — see its own comment), which alone would
   * catch a swap here; the brand remains what protects Ask against Recap,
   * whose shape is still identical.
   */
  const resolveProviderForAsk = buildAskProviderResolver({
    getCurrentSession: () => sessionManager.getCurrentSession(),
    getGlobalAnswers: () => settings.get().answers,
    resolveProviderWithAnswers,
  });
  const resolveProviderForDigest = buildDigestProviderResolver({
    getGlobalAnswers: () => settings.get().answers,
    // The digested session's own recorded settings, read by id — never the
    // live session (see `buildDigestProviderResolver`'s own doc comment for
    // the full account of why this, and not `getGlobalReasoningMode` alone,
    // is the actual fix).
    getSessionSettings: (sessionId) => readStoredSessionSettings(sessionsRoot, sessionId),
    resolveProviderWithAnswers,
  });
  const resolveProviderForRecap = buildRecapProviderResolver({
    getGlobalAnswers: () => settings.get().answers,
    resolveProviderWithAnswers,
  });

  // docs/execution-plan.md Phase 9: the post-session digest loop
  // (D17/D24/D26). Replaces Phase 7/8's single fixed placeholder event log
  // and screenshots directory — every session now gets its own real,
  // closeable folder under `sessionsRoot`; see the Phase 9
  // entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-9--persistence-and-the-post-session-loop) for the full account of what "close a session" means in this
  // build (an explicit UI action — Home starts a session, the session
  // widget's Stop closes it).
  //
  // `onDigestStarted`/`onDigestFinished` broadcast to every window directly
  // here (not inside `session.ipc.ts`) because they must be supplied at
  // *construction* time, before `registerSessionIpc` ever runs — see
  // `session.ipc.ts`'s own doc comment for the full reasoning.
  // One store for the whole app: `registerCallAudioIpc` below records through
  // it, and the session manager reads a call's recorded audio from it to hold
  // the 8 h limit on continuing a call (ADR-0083).
  const callAudioStore = createCallAudioStore(sessionsRoot);
  // A crash or quit can leave a Stage B diarization child behind (ADR-0096);
  // reap it by its identity record before this launch can spawn another.
  void cleanupOrphanedEngine(engineRecordPath(userData, "sherpa-diarization")).catch((error) => {
    log("warn", "diarization.orphanCleanupFailed", {
      message: error instanceof Error ? error.message : String(error),
    });
  });
  // The structured call recap (ADR-0082): resolved like the digest (the
  // session's own recorded answers), run one at a time right after each
  // digest, and resumed below for calls left `pending`.
  const callRecapRunner = new CallRecapRunner({
    sessionsRoot,
    profilesRoot,
    resolveProvider: buildCallRecapProviderResolver({
      getGlobalAnswers: () => settings.get().answers,
      getSessionSettings: (sessionId) => readStoredSessionSettings(sessionsRoot, sessionId),
      resolveProviderWithAnswers,
    }),
    isDigestRunning: (sessionId) => sessionManager.isDigestInFlight(sessionId),
    getLocalDeviceId: () => localDeviceId,
    onStarted: (sessionId) => broadcastToAllWindows(IPC_CHANNELS.callRecapStarted, sessionId),
    onFinished: (sessionId, outcome) =>
      broadcastToAllWindows(IPC_CHANNELS.callRecapFinished, { sessionId, outcome }),
  });
  // Stage B post-call speaker refinement (ADR-0096): awaited before each
  // recap, cancelled when a call is continued, and triggered manually from
  // Call Replay's "Re-detect speakers…".
  const refinementRunner = new RefinementRunner({
    sessionsRoot,
    userData,
    isEnabled: () => settings.get().speakerDiarizationEnabled,
    onChanged: (sessionId) => broadcastToAllWindows(IPC_CHANNELS.sessionSpeakersChanged, sessionId),
  });
  const sessionManager = new SessionManager({
    sessionsRoot,
    profilesRoot,
    resolveProvider: resolveProviderForDigest,
    callRecap: {
      markPendingAtClose: (sessionId) => callRecapRunner.markPendingAtClose(sessionId),
      runAfterDigest: (sessionId) => callRecapRunner.runAfterDigest(sessionId),
      cancel: (sessionId) => callRecapRunner.cancel(sessionId),
    },
    diarizationRefinement: {
      refineBeforeRecap: (sessionId) => refinementRunner.refineBeforeRecap(sessionId),
      cancel: (sessionId) => refinementRunner.cancel(sessionId),
    },
    defaultSettings: () => sessionSettingsFrom(settings.get()),
    getOwnerDeviceId: () => localDeviceId,
    onSessionFinalized: () => {
      void syncEngine?.syncNow();
    },
    getCallAudioMs: async (sessionId) =>
      callAudioMs(await callAudioStore.readManifest(sessionId).catch(() => null)),
    onDigestStarted: (sessionId) => {
      broadcastToAllWindows(IPC_CHANNELS.sessionDigestStarted, sessionId);
    },
    onDigestFinished: (sessionId, outcome: DigestRunOutcome) => {
      broadcastToAllWindows(IPC_CHANNELS.sessionDigestFinished, {
        sessionId,
        outcome,
      });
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
  // Recaps a quit or crash left `pending` resume after the digests have been
  // queued, so a call whose digest is resuming gets its recap after it.
  void sessionManager
    .resumePendingDigests()
    .then(() => callRecapRunner.ensurePending())
    .catch((error: unknown) =>
      log("warn", "recap.resume-failed", {
        message: error instanceof Error ? error.message : String(error),
      }),
    );

  // docs/execution-plan.md Phase 6 (D30): the profile editor is locked while
  // a session is running — now backed by the real SessionManager instead of
  // the Phase 8 placeholder that always reported unlocked.
  registerProfilesIpc({
    profilesRoot,
    isSessionActive: () => sessionManager.isSessionActive(),
    onProfileDeleted: (slug) => {
      if (DEFAULT_PROFILE_SEEDS.some((seed) => seed.slug === slug)) {
        syncStateStore.recordDeletedSeedSlug(slug);
      }
    },
  });

  // The Yui account (ADR-0051, ADR-0059): sign-in in the browser through Better
  // Auth's Electron client, the session in the Keychain (`safeStorage`) in one file per web origin
  // (<userData>/account-<host>.enc), and every call through the web origin's /api/* proxy.
  // The web origin is MAIN_VITE_WEB_URL (see .env.example): localhost:3001 by default in
  // development, and none in a packaged build made without it (sign-in then says so).
  removeLegacySimulatedAccount(userData);
  removeLegacySharedSession(userData);
  const webOrigin = resolveWebOrigin({
    configured: import.meta.env.MAIN_VITE_WEB_URL,
    isPackaged: app.isPackaged,
  });
  const ledgerStore = new FreeSessionsLedgerStore(userData);
  let freeSessionsBacking: FreeSessionsService | undefined;
  const account = new YuiAccountAdapter({
    webOrigin,
    signIn: webOrigin === null ? null : createElectronBrowserSignIn(webOrigin),
    sessions:
      webOrigin === null
        ? NO_SESSION_STORE
        : new KeychainSessionStore(
            join(userData, sessionFileName(webOrigin)),
            safeStorage,
            webOrigin,
          ),
    openExternal: (url) => shell.openExternal(url),
    trialClaims: {
      unsentClaims: (origin, accountId) =>
        freeSessionsBacking?.unsentClaims(origin, accountId) ?? [],
      markClaimsSent: (origin, accountId, claimIds) =>
        freeSessionsBacking?.markClaimsSent(origin, accountId, claimIds),
    },
  });
  const freeSessions = new FreeSessionsService({
    ledger: ledgerStore,
    account,
    canSignIn: webOrigin !== null,
  });
  freeSessionsBacking = freeSessions;
  accountService = account;
  registerAccountIpc({ service: account });
  registerFreeSessionsIpc({ service: freeSessions });
  registerCallRecapIpc({ sessionsRoot, runner: callRecapRunner, freeSessions });
  // Links queued before this point (a cold start by the link) are dispatched now.
  deepLinks.start();

  // Cloud Sync (docs/features/cloud-sync.md): opt-in, filesystem-first sync for profiles,
  // scripts, meetings and finalized sessions (Slice 2). Binary media stays local.
  const engine = new SyncEngine({
    profilesRoot,
    scriptsRoot,
    sessionsRoot,
    meetingsRoot,
    conflictsRoot: join(userData, "sync-conflicts"),
    stateStore: syncStateStore,
    transport: {
      binding: () => account.syncBinding(),
      post: (path, body) => account.syncPost(path, body),
      uploadBlob: (docId, bytes, profileSlug) => account.syncUploadBlob(docId, bytes, profileSlug),
      downloadBlob: (storageId) => account.syncDownloadBlob(storageId),
    },
    scriptsAdapter: createScriptsSyncAdapter(scriptsRoot),
    getActiveProfileSlug: () => sessionManager.getCurrentSession()?.profileSlug ?? null,
    onScriptsChanged: () => broadcastToAllWindows(IPC_CHANNELS.scriptsChanged, undefined),
    onSessionsChanged: () => broadcastToAllWindows(IPC_CHANNELS.sessionHistoryChanged, undefined),
    onMeetingsChanged: () => broadcastToAllWindows(IPC_CHANNELS.meetingsChanged, undefined),
  });
  syncEngine = engine;
  account.onChange(() => {
    void engine.handleAccountChange();
  });
  registerSyncIpc({ service: engine, broadcast: broadcastToAllWindows });
  void account.refresh().finally(() => {
    void engine.handleAccountChange();
  });

  // Auto-update (ADR-0061): inert unless packaged; never installs during a session.
  const updates = createAutoUpdater({
    updater: electronUpdater.autoUpdater,
    isPackaged: app.isPackaged,
    isSessionActive: () => sessionManager.isSessionActive(),
    broadcast: broadcastToAllWindows,
    onWindowFocus: (listener) => app.on("browser-window-focus", listener),
    scheduleEvery: (listener, ms) => setInterval(listener, ms),
  });
  registerUpdatesIpc(updates);
  registerNoticesIpc(() => ({ resourcesPath: process.resourcesPath, appPath: app.getAppPath() }));
  updates.start();

  // Threads (meetings) and the History actions on stored calls: assign to a
  // thread, delete. Lives under <userData>/meetings next to sessions/.
  registerMeetingsIpc({
    meetingsRoot,
    sessionsRoot,
    getActiveSessionId: () => sessionManager.getCurrentSessionId(),
  });

  // App-wide scripts (ADR-0090): Markdown the person reads during a session,
  // never sent to the model. A sibling of profiles/, owned by no profile.
  registerScriptsIpc({
    scriptsRoot,
    broadcast: broadcastToAllWindows,
  });

  // Call replay's transcript corrections (flags and edits) in each stored
  // call's own `review.json`; the event log is never rewritten.
  registerSessionReviewIpc({ sessionsRoot });

  // Per-call speaker state in each stored call's own `speakers.json` sidecar
  // (ADR-0096); the event log stays immutable.
  registerSessionSpeakersIpc({ sessionsRoot, broadcast: broadcastToAllWindows });
  // Manual Stage B re-detection (`Re-detect speakers…`, ADR-0096). The runner
  // validates the call id and speaker-count hint; the event log is untouched.
  ipcMain.handle(IPC_CHANNELS.diarizationRedetect, async (_event, raw: unknown) => {
    await refinementRunner.redetect(parseDiarizationRedetectRequest(raw));
  });

  // The session checklist: the profile's lines plus reminders added during the
  // call, kept in the session's own folder and broadcast to every window.
  registerChecklistIpc({
    store: new SessionChecklistStore({ sessionsRoot, profilesRoot }),
    broadcast: broadcastToAllWindows,
  });

  // The language-model counterpart (Phase 11 Task 5, extended by roadmap §1
  // with in-app downloads) — `llm-models.ipc.ts`'s own doc comment explains
  // the differences the retired Whisper model IPC used to show. `getLocalReasoningModelId`
  // is read fresh on every call, the same "never cached" contract
  // `resolveProviderWithAnswers`'s own `computeLocalReasoningAvailable` call
  // keeps. `isModelInUse` reads the local reasoning subsystem's own one
  // child slot (`localReasoning.activeModelId()`) so a download can never
  // rewrite a file that subsystem may still have mapped.
  registerLlmModelsIpc({
    userData,
    getLocalReasoningModelId: () => localModelIdFor(settings.get().answers),
    broadcast: broadcastToAllWindows,
    isModelInUse: (modelId) => localReasoning.activeModelId() === modelId,
  });

  // The transcription checkpoint's in-app download (ADR-0024: weights are
  // downloaded, engines ship with the app). Its state rides on the engine
  // list below, so Home and Settings read both from one call.
  const transcriptionModel = registerTranscriptionModelIpc({
    userData,
    broadcast: broadcastToAllWindows,
    // A session already running without the model is `down`; the download
    // finishing revives it in place (ADR-0036). Declared below, called later.
    onInstalled: () => {
      transcriptionService.retryIfDown("model-missing");
    },
  });

  // The speaker-diarization ONNX bundle's in-app download (ADR-0096). A
  // missing bundle never blocks session startup: live clustering and offline
  // refinement simply stay off until the two pinned files are on disk.
  registerDiarizationModelIpc({ userData, broadcast: broadcastToAllWindows });

  // docs/execution-plan.md Phase 7: the live session thread — now backed by
  // the current session's own real event log/screenshots folder (via
  // `sessionManager`) instead of Phase 7's single fixed placeholder file.
  // Every main-process consumer of "the screen" (screenshots, Analyze screen,
  // the Windows display-media handler) resolves the display through this one
  // function, so none can drift back to reading only the global default.
  const captureDisplayId = (): string | null =>
    effectiveCaptureDisplayId(
      sessionDisplay,
      sessionManager.getCurrentSession()?.settings.captureDisplayId ?? null,
      settings.get().captureDisplayId,
    );
  const threadIpc = registerThreadIpc({
    eventLog: sessionManager.eventLog,
    getScreenshotsRoot: () => sessionManager.getScreenshotsRoot(),
    getCaptureDisplayId: () => captureDisplayId(),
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
  // Stage A live speaker clustering (ADR-0096): CAM++ runs in a Node worker
  // over onnxruntime-web WASM. Enabled live from the setting and the
  // downloaded model bundle; a missing model simply yields no `voiceId`.
  // Centroids stay in memory for this session only and are never persisted.
  const liveDiarizer = new LiveDiarizer({
    enabled: () => settings.get().speakerDiarizationEnabled && diarizationModelsInstalled(userData),
    modelPath: () => diarizationModelPath(userData, "embedding"),
  });
  const transcriptionService = new TranscriptionService({
    userData,
    // Read at every `start()`, not fixed here at construction: this is what
    // The session's own transcription model when a record names one. Nothing
    // sets it any more — the only engine ships one checkpoint (ADR-0022), so
    // there is nothing to choose — but a session recorded before ADR-0025 has
    // a Whisper model id in it, and the locator takes the argument.
    getModelId: () => sessionManager.getCurrentSession()?.settings.transcriptionModelId ?? "",
    // The session that is starting owns this choice (ADR-0017): Home's
    // control writes `SessionSettings.transcriptionMode`, and Settings only
    // supplies the default a session inherits when it starts. Read at
    // `start()`, so the running session keeps the engine it started with.
    getTranscriptionMode: () =>
      sessionManager.getCurrentSession()?.settings.transcriptionMode ??
      settings.get().transcriptionMode,
    getCurrentSessionId: () => sessionManager.getCurrentSessionId(),
    appendAndBroadcast: (event) => threadIpc.appendAndBroadcast(event),
    onStateChanged: (state) => transcriptionIpc.broadcastState(state),
    getLiveCaptions: () => settings.get().liveCaptions,
    onCaption: (update) => transcriptionIpc.broadcastCaption(update),
    liveDiarizer,
    existingVoiceIndex: (sessionId) => existingNextVoiceIndex(sessionsRoot, sessionId),
  });
  // Sleep and wake reach the capture owner, which closes open audio before
  // the lid shuts and rebuilds its inputs after (spec 2026-10-13 §4.3).
  registerPowerEvents({ powerMonitor, broadcast: broadcastToAllWindows });
  const transcriptionIpc = registerTranscriptionIpc({
    service: transcriptionService,
    getReplayFixtures: () => loadReplayFixtures(process.env),
    // Only the local engines: `gemini-live` is a preference D14 records and
    // nothing implements, so offering it as a choice would be a lie.
    listEngines: async () =>
      Promise.all(
        LOCAL_TRANSCRIPTION_MODES.map(async (mode) => ({
          mode,
          installed: await transcriptionEngineInstalled(mode, userData, ""),
          model: await transcriptionModel.modelState(),
        })),
      ),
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
      resolveProvider: resolveProviderForAsk,
      readScreenshotAsDataUrl: (imageRef: string) => {
        const screenshotsRoot = sessionManager.getScreenshotsRoot();
        return screenshotsRoot
          ? readScreenshotAsDataUrl(screenshotsRoot, imageRef)
          : Promise.resolve(null);
      },
      getLocale: () => settings.get().locale,
      getSessionDir: () => sessionManager.getSessionDir(),
      getSessionKind: () => sessionKindOf(sessionManager.getCurrentSession()?.settings),
      freeSessions,
    },
    transcription: {
      ipc: transcriptionIpc,
      service: transcriptionService,
      getCurrentSessionId: () => sessionManager.getCurrentSessionId(),
    },
    // The rail's Ask button: the same question-less Ask the shortcut below
    // runs, plus the panel brought on screen so the answer has somewhere to
    // appear. `router` and `askIpc` are used inside the callback only, so
    // both exist by the time it can run.
    onRunAboutTheCall: () => {
      if (!router.isSessionActive()) return;
      router.showPanel();
      askIpc.broadcastAskAboutTheCall();
    },
    // `panel` is declared further down (it needs `preloadPath`, constructed
    // between here and there) — safe to reference from this closure for the
    // same reason `router` is safe inside `registerAppIpc` above: the
    // callback only ever runs later, once the shortcut fires.
    getPanelWindow: () => (panel.window.isDestroyed() ? null : panel.window),
    // Each Ask writes through the session it started in (ADR-0033 D5).
    bindSessionLog: () => sessionManager.bindCurrentSession(),
  });

  // The manual Recap job (spec 2026-09-11 §7), registered right after Ask
  // for the same reason: `registerSessionIpc`'s `onClosing` below needs its
  // `abortAll` too — a session close cancels any in-flight recap exactly
  // like it cancels any in-flight ask.
  const recapIpc = registerRecapIpc({
    recapDeps: {
      profilesRoot,
      eventLog: sessionManager.eventLog,
      resolveProvider: resolveProviderForRecap,
      freeSessions,
    },
    getCurrentSession: () => sessionManager.getCurrentSession(),
    bindSessionLog: () => sessionManager.bindCurrentSession(),
    transcription: {
      ipc: transcriptionIpc,
      service: transcriptionService,
      getCurrentSessionId: () => sessionManager.getCurrentSessionId(),
    },
  });

  // Spec "Two windows, both protected", "One renderer bundle", "Window
  // lifecycle": this app opens exactly three windows — the base app
  // (configure the call), the widget (floating over it) and the panel (beside
  // it) — all invisible to screen capture, all served by the same renderer
  // bundle, each told which surface it is through its own URL.
  const preloadPath = join(__dirname, "../preload/index.js");
  // The Phase 2 acceptance harness (`e2e/overlay-acceptance/`), gated on an
  // env var that is never set in any normal run, dev or packaged. See
  // `windows/load-renderer.ts` for what it paints and why.
  const acceptanceMarkerColor = process.env["OVERLAY_ACCEPTANCE_MARKER_COLOR"];
  const loadFor =
    (surface: AppSurface) =>
    (window: BrowserWindow): void => {
      window.webContents.setWindowOpenHandler(({ url }) => {
        // Never open an external URL inside the app's own window.
        void shell.openExternal(url);
        return { action: "deny" };
      });
      loadRenderer(window, {
        surface,
        isDev: is.dev,
        devServerUrl: process.env["ELECTRON_RENDERER_URL"],
        rendererIndexPath: join(__dirname, "../renderer/index.html"),
        acceptanceMarkerColor,
      });
    };

  // Created first so Playwright's `firstWindow()` — and `e2e/app.spec.ts` —
  // keep meaning the base app.
  const mainWindow = registerMainWindow({
    preloadPath,
    store: mainWindowState,
    ...(process.platform === "linux" ? { icon } : {}),
    loadRenderer: loadFor("main"),
    isQuitting: () => quitting,
  });
  registerMainWindowIpc({ setMode: mainWindow.setMode });
  // A signed-in person who comes back to the app gets a fresh read of their
  // plan, at most once a minute. Offline never signs anyone out.
  mainWindow.window.on("focus", () => {
    void account.refresh({ minIntervalMs: ACCOUNT_REFRESH_MIN_INTERVAL_MS });
  });
  const overlay: OverlayWindow = registerOverlayWindow({
    preloadPath,
    store: overlayWindowState,
    ...(process.platform === "linux" ? { icon } : {}),
    loadRenderer: loadFor("widget"),
    isQuitting: () => quitting,
    // Derived, never written twice: a floor above either of the widget's own
    // sizes clamps `setSize` silently. See `SESSION_WINDOW_FLOOR`.
    minSize: SESSION_WINDOW_FLOOR,
    // Never: the widget's size is derived from its state, every time, and the
    // person cannot resize it (spec "Position, size and persistence"). Only
    // its position is theirs, so only `{ x, y }` is persisted — otherwise the
    // 640×72 collapsed bar main itself just set would be written back as if
    // they had chosen it.
    shouldPersistSize: () => false,
  });
  // The panel window (spec "Two windows, both protected"): its own
  // protected window, shown and hidden by the router below alongside the
  // widget. Its first-ever position is to the right of the widget's current
  // bounds; every subsequent launch restores whatever was persisted instead.
  const panel = registerPanelWindow({
    preloadPath,
    store: panelWindowState,
    ...(process.platform === "linux" ? { icon } : {}),
    loadRenderer: loadFor("panel"),
    isQuitting: () => quitting,
    initialBounds: () => {
      const displays = screen.getAllDisplays().map((display) => ({
        id: String(display.id),
        workArea: display.workArea,
      }));
      const display = resolveActiveDisplay(
        railPlacement.get().active,
        displays,
        String(screen.getPrimaryDisplay().id),
      );
      const workArea = display?.workArea ?? screen.getPrimaryDisplay().workArea;
      const placement = railPlacement.placementFor(display?.id ?? "");
      const rail = resolveRailBounds(workArea, placement, SESSION_WINDOW_SIZES.collapsed);
      return dockPanelBounds(rail, placement.side, workArea, PANEL_DEFAULT_SIZE);
    },
  });

  // Where both session windows are: the rail flush to a display edge, the
  // panel docked beside it until the person moves it. The decisions are pure
  // (`windows/rail-placement.ts`, `dockPanelBounds`); this reads real
  // displays and applies them. `sessionWindowIpc` and `panelIpc` are declared
  // below — these callbacks only run later, from window events.
  const rail = createRailController({
    rail: overlay.window,
    panel: panel.window,
    railStore: railPlacement,
    panelStore: panelWindowState,
    screen,
    platform: process.platform,
    onSideChanged: (side) => sessionWindowIpc.broadcastSide(side),
    onPanelMovedChanged: (moved) => panelIpc.broadcastMoved(moved),
  });

  // The rail's microphone and screenshot-display menus: one small protected
  // window, created the first time a menu opens. The rail is too narrow to
  // hold them and a native menu is not capture-protected, so they are a
  // window of their own beside it (`windows/rail-popover-controller.ts`).
  const railPopover = createRailPopover({
    rail: {
      getBounds: () => overlay.window.getBounds(),
      isDestroyed: () => overlay.window.isDestroyed(),
      focus: () => overlay.window.focus(),
      send: (channel, payload) => {
        if (!overlay.window.isDestroyed()) overlay.window.webContents.send(channel, payload);
      },
      on: (event, listener) => {
        if (event === "move") overlay.window.on("move", listener);
        else overlay.window.on("resize", listener);
      },
    },
    screen,
    createHost: (onBlur) =>
      createPopoverWindow({
        preloadPath,
        ...(process.platform === "linux" ? { icon } : {}),
        loadRenderer: loadFor("popover"),
        isQuitting: () => quitting,
        onBlur,
      }),
    getSide: () => rail.side,
    baseProtectionEnabled: shouldEnableContentProtection({
      isPackaged: app.isPackaged,
    }),
    platform: process.platform,
    openSoundSettings: () =>
      void shell.openExternal("x-apple.systempreferences:com.apple.Sound-Settings.extension"),
  });
  registerRailPopoverIpc({
    open: (request) => railPopover.open(request),
    update: (content) => railPopover.update(content),
    close: (reason) => railPopover.close(reason),
    select: (selection) => railPopover.select(selection),
    reportHeight: (height) => railPopover.reportHeight(height),
    getState: () => railPopover.getState(),
    openSoundSettings: () => railPopover.openSoundSettings(),
  });

  // The renderer log bridge (spec 2026-09-12 §3.4, ADR-0013): maps a
  // forwarded record's sending `WebContents` to the surface that owns it, so
  // `origin` names the real window rather than trusting the renderer's own
  // claim. Registered here, once all three windows exist, for the same
  // reason `registerAskCutoffIpc` below is.
  registerLogIpc({
    getSurfaceForWebContents: (webContents) => {
      if (webContents === mainWindow.window.webContents) return "main";
      if (webContents === overlay.window.webContents) return "widget";
      if (webContents === panel.window.webContents) return "panel";
      return null;
    },
  });

  // The Ask cutoff, brokered (spec §7). The composer is in the panel window
  // and `markCutoff()` reads the live VAD frame index off the capture rigs,
  // which exist only in the widget's renderer — so the freeze is relayed to
  // that one window and back. Registered here rather than beside
  // `registerAskIpc` above because it is the first Ask concern that needs a
  // live window: the widget's `webContents` is the capture owner, and it only
  // exists from this point on.
  registerAskCutoffIpc({
    captureOwner: () => (overlay.window.isDestroyed() ? null : overlay.window.webContents),
    // Never asks a window that cannot be capturing: with no session there is
    // no run to freeze, and the Ask gets its honest `null` immediately rather
    // than after a wait whose answer is already known.
    isSessionActive: () => sessionManager.isSessionActive(),
  });

  // Call audio (plan 2026-10-24, WP1): the rail window records the running
  // session into `sessions/<id>/audio/`; any window reads stored audio back.
  // Registered here because the writer check needs the widget's `webContents`
  // and the export dialog the main window, both of which exist from here on.
  // Launch runs crash recovery and retention once, then retention every 24 h.
  const callAudioIpc = registerCallAudioIpc({
    store: callAudioStore,
    getActiveSessionId: () => sessionManager.getCurrentSessionId(),
    isSessionWindow: (sender) =>
      !overlay.window.isDestroyed() && sender === overlay.window.webContents,
    getRetentionDays: () => settings.get().callAudioRetentionDays,
    broadcast: broadcastToAllWindows,
    showSaveDialog: (dialogOptions) =>
      mainWindow.window.isDestroyed()
        ? dialog.showSaveDialog(dialogOptions)
        : dialog.showSaveDialog(mainWindow.window, dialogOptions),
  });
  app.once("will-quit", () => callAudioIpc.dispose());

  // Which surface is visible follows the session lifecycle and nothing else —
  // the decision itself is pure (`windows/window-router.ts`); this is the only
  // place the real windows are wired to it.
  const router = createWindowRouter({
    main: {
      show: () => mainWindow.show(),
      hide: () => mainWindow.hide(),
      isVisible: () => mainWindow.window.isVisible(),
    },
    widget: {
      // `restore()`, never `show()`: the widget never steals focus.
      show: () => overlay.restore(),
      hide: () => overlay.hide(),
      isVisible: () => overlay.window.isVisible(),
    },
    panel: {
      show: () => panel.show(),
      hide: () => panel.hide(),
      isVisible: () => panel.window.isVisible(),
    },
    widgetOnly: Boolean(acceptanceMarkerColor),
    // The rail shows a "Session ended" card; the renderer clears it after the same time.
    widgetLingerMs: SESSION_ENDED_CARD_MS,
    // macOS only: the Dock icon and the Cmd+Tab entry are one process-level
    // switch (`app.dock` is undefined elsewhere). On Windows the taskbar
    // entry belongs to the main window, so hiding that window already
    // unlists the app — the widget and panel are `setSkipTaskbar(true)`.
    // The tray icon follows on every platform (ADR-0079): the menu bar /
    // notification area is drawn by the OS, outside any window's content
    // protection, so it is the one place a screen share would still show Yui.
    // `tray` is created after `router.start()` runs, so the launch call finds
    // it null and the icon starts visible on its own (no session at launch).
    appSwitcherPresence: {
      setListed: (listed) => {
        if (listed) void app.dock?.show().then(applyDevDockIcon);
        else app.dock?.hide();
        tray?.setVisible(listed);
      },
    },
  });
  // Every "bring the app forward" trigger goes through the router: the Dock/
  // taskbar (`app.on("activate")` below), the tray's Show item, and a second
  // launch (`second-instance`, subscribed at module load).
  activateApp = () => router.activate();

  // Every window, the selector popover included: "Visible in screen share"
  // is app-wide, so it must never leave one window exposed while the others
  // stay protected — and the status every indicator renders is derived from
  // all of them plus whether this build and platform can protect at all
  // (ADR-0066).
  registerOverlayIpc({
    session: overlay,
    protectedWindows: [mainWindow, overlay, panel, railPopover],
    // The main window's material follows the same status (ADR-0066). So do the
    // resizable edges: while hidden the OS must draw no resize cursor over Yui
    // (issue #279). The rail is never resizable and the popover is created
    // non-resizable, so only the main window and the panel change. Runs at
    // registration too, so every window starts locked before anything shows.
    onStatusChanged: (status) => {
      mainWindow.applyShareMaterial(status);
      const hidden = !status.visible;
      mainWindow.applyCaptureHidden(hidden);
      panel.applyCaptureHidden(hidden);
    },
    canHide: canHideFromCapture({
      buildCanProtect: shouldEnableContentProtection({ isPackaged: app.isPackaged }),
      platform: process.platform,
      osRelease: release(),
    }),
  });
  const sessionWindowIpc = registerSessionWindowIpc({
    // Sizes the rail's window to whatever state its renderer now reports and
    // seats it (and the panel beside it) on its display edge. No stored size
    // is consulted: both are derived from the state and the measured content.
    onLayout: (layout) => rail.setRailSize(resolveSessionWindowSize(layout)),
    getSide: () => rail.side,
    broadcast: broadcastToAllWindows,
  });
  // The panel's own collapse button, answered by the one thing that decides
  // what is on screen — the same call the `togglePanel` shortcut makes — and
  // the read side the widget's toggle needs, since the panel it names is a
  // different window now.
  const panelIpc = registerPanelIpc({
    collapse: () => router.togglePanel(),
    isVisible: () => router.isPanelVisible(),
    getMoved: () => rail.panelMoved,
    returnToRail: () => rail.returnPanelToRail(),
    // The rail's Checklist row: the panel comes up if it was hidden (never
    // taking focus — `showInactive`), then the panel window is told which
    // tab to select. Selecting is the panel renderer's own state change; it
    // reports the result back through `panel:report-tab`.
    showTab: (tab) => {
      router.showPanel();
      if (!panel.window.isDestroyed()) {
        panel.window.webContents.send(IPC_CHANNELS.panelSelectTab, tab);
      }
    },
    broadcast: broadcastToAllWindows,
  });
  // Subscribed to the window's own events rather than to the three callers
  // that change it: this reports what actually happened, so the shortcut, the
  // panel's collapse button and the session lifecycle all reach the widget's
  // label through exactly one path.
  const broadcastPanelVisibility = (): void =>
    panelIpc.broadcastVisibility(panel.window.isVisible());
  panel.window.on("show", broadcastPanelVisibility);
  panel.window.on("hide", broadcastPanelVisibility);

  // Displays come and go ("a stranded window comes home"): unplugging the
  // one the rail lives on must never leave it unreachable, and nobody drags a
  // window they cannot see, so this never waits to be asked. The rail goes to
  // the primary display at that display's remembered placement while its own
  // is gone — and home again when it returns, because the person's choice is
  // remembered, never overwritten by the fallback. A work area changing (the
  // Dock hiding, a resolution change) re-seats it for the same reason. A
  // panel the person placed by hand is rescued by the same `isReachable` /
  // `rehomeBounds` pair every window always had.
  screen.on("display-removed", () => rail.apply());
  screen.on("display-added", () => rail.apply());
  screen.on("display-metrics-changed", () => rail.apply());

  // Nothing is on screen until both windows can be shown without a white
  // flash (Electron's own `show: false` + `ready-to-show` pattern); the router
  // then decides which one it actually is.
  void Promise.all([whenReadyToShow(mainWindow.window), whenReadyToShow(overlay.window)]).then(() =>
    router.start(),
  );

  // Session lifecycle (Phase 9), now also the engine's start/stop trigger
  // (spec §7) and what moves the app between its two surfaces: starting a
  // session starts the engine without waiting for Whisper and hands the
  // screen to the session window, and closing one aborts every in-flight ask
  // and then invalidates the run before the durable close, so no in-flight
  // result can land in a session that is already closed.
  // A part ends by itself after a long sleep or at 8 h (ADR-0083), through
  // the same close path as End, so the digest runs. Quit is in `will-quit`.
  const autoClose = registerSessionAutoClose({
    powerMonitor,
    getCurrentSession: () => sessionManager.getCurrentSession(),
    appendEvent: (event) => threadIpc.appendAndBroadcast(event),
    close: (endReason) => sessionIpc.closeCurrent(endReason),
  });
  const sessionIpc = registerSessionIpc({
    sessionsRoot,
    sessionManager,
    freeSessions,
    onChanged: () => autoClose.sync(),
    onStarted: (sessionId) => {
      // Seat the rail and dock the panel before either is shown, so neither
      // appears at a position left over from a previous layout.
      rail.apply();
      sessionDisplay.clear();
      transcriptionService.start(sessionId);
      router.onSessionStarted();
    },
    // A session never starts on a transcription mode nothing implements
    // (owner decision 2026-10-13: `gemini-live` is disabled, not removed).
    transcriptionModeAvailable: (mode) =>
      (LOCAL_TRANSCRIPTION_MODES as readonly string[]).includes(mode),
    defaultTranscriptionMode: () => settings.get().transcriptionMode,
    onClosing: async () => {
      recapIpc.abortAll();
      // Bounded: an in-flight Ask gets up to a second to write its row into
      // this session before the session's log goes away (ADR-0033).
      await askIpc.abortAll();
      // Stop waits, bounded, for the last words to be transcribed (owner
      // decision on spec D10): what is still pending after 3 s is written
      // down as a `session-closed` gap rather than discarded unseen.
      await transcriptionService.drain(STOP_DRAIN_MS);
      return transcriptionService.stop();
    },
    onClosed: () => {
      sessionDisplay.clear();
      railPopover.close("session-ended");
      router.onSessionClosed();
    },
  });

  // Windows-only real system-audio path (`capture/system-audio-strategy.ts`):
  // registers `setDisplayMediaRequestHandler` so the renderer's standard
  // `getDisplayMedia({audio:true,...})` resolves to real loopback audio. A
  // no-op to register on any other platform, so it is simply never called
  // there rather than registered-then-ignored.
  if (process.platform === "win32") {
    registerDisplayMediaHandler(() => captureDisplayId());
  }

  // The global shortcut subsystem. Exactly three shortcuts exist
  // (docs/adr/0049-three-global-shortcuts.md): hide/show the overlay, "Assist
  // me", and "Assist me" with a screenshot.
  const shortcutHandlers: ShortcutHandlers = {
    // The panel is its own window; the router owns its visibility and is
    // itself a no-op with no session running — there is no panel to show.
    togglePanel: () => router.togglePanel(),
    // Cmd/Ctrl+Enter. A no-op with no session running — there is no panel and
    // nothing to ask about — otherwise it relays to the panel, which already
    // knows how to run an ask (its state machine, its streaming updates, its
    // pending-speech decision): main never runs one itself.
    askAboutTheCall: () => {
      if (router.isSessionActive()) askIpc.broadcastAskAboutTheCall();
    },
    // Cmd/Ctrl+Shift+Enter. During a session it asks the panel to run "Assist
    // me" with a screenshot attached; with no session it only captures a
    // standalone screenshot.
    captureScreenshot: () => {
      if (router.isSessionActive()) askIpc.broadcastAnalyzeScreen();
      else void threadIpc.captureScreenshot();
    },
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
    void askIpc.abortAll();
    recapIpc.abortAll();
    sessionManager.abortDigests();
    autoClose.dispose();
    liveDiarizer.dispose();
    callRecapRunner.abortAll();
    refinementRunner.abortAll();
    void Promise.allSettled([
      transcriptionService.stop({ awaitChild: true }),
      localReasoning.stop(),
      // Quitting ends the running part (ADR-0083): the durable close only.
      // The digest was stopped above, so its `pending` mark is resumed on
      // the next launch; a recording left open is completed by
      // `recoverInterrupted` then.
      sessionManager.closeSession("quit"),
    ]).finally(() => setImmediate(() => app.quit()));
  });

  tray = createTray({
    // "Show" means the base app: the tray is how someone gets back to it
    // while a session runs, without ending the session.
    showApp: () => router.showBase(),
    getSettings: () => settings.get(),
    onLocaleChange: (locale: Locale) => apply({ locale }),
    onQuit: () => app.quit(),
  });

  app.on("activate", () => {
    // Clicking the Dock/taskbar icon is a deliberate request to bring the app
    // forward — the router answers with whichever surface is current, so
    // during a session that is the session window and not the hidden base app.
    if (BrowserWindow.getAllWindows().length === 0) void bootstrap();
    else router.activate();
  });

  app.on("before-quit", () => {
    quitting = true;
  });
}

void app.whenReady().then(() => {
  electronApp.setAppUserModelId(APP_ID);
  applyDevDockIcon();
  // The macOS accent popover is a system window a share captures (ADR-0073
  // amendment 2026-11-05); off before any window exists. Dead keys still work.
  registerPressAndHoldOff(process.platform, systemPreferences);
  // `yui://` links go to the packaged app only. In development the Electron
  // binary would be registered instead, which macOS does not route reliably and
  // which would steal the scheme from an installed Yui; development builds sign
  // in with the pasted code (ADR-0059 §4).
  if (app.isPackaged) app.setAsDefaultProtocolClient("yui");
  // A `bun run dev` whose terminal is closed must not live on as an orphan.
  quitWithDevParent({ isPackaged: app.isPackaged, quit: () => app.quit() });

  // F12 toggles DevTools in dev; Cmd/Ctrl+R is ignored in production.
  app.on("browser-window-created", (_event, window) => optimizer.watchWindowShortcuts(window));

  void bootstrap();
});

app.on("window-all-closed", () => {
  // The window only hides, so this fires on real teardown. macOS apps
  // conventionally stay resident until the user quits explicitly.
  if (process.platform !== "darwin") app.quit();
});
