/**
 * Every IPC channel the app uses, in one place. The main process registers
 * these names (`src/main/ipc/*`) and the preload bridge (`src/preload`)
 * consumes the very same object, so a typo shows up as a type error rather
 * than a silently dead handler — see `general-knowledge/desktop/ipc-contract.md`,
 * the pattern this file follows.
 */
export const IPC_CHANNELS = {
  appGetVersion: "app:get-version",
  settingsGet: "settings:get",
  settingsUpdate: "settings:update",
  /** main -> renderer, broadcast whenever settings change (e.g. from the tray). */
  settingsChanged: "settings:changed",
  /**
   * The debug/demo content-protection override — never persisted, always
   * `false` on launch. See `docs/adr/0008-debug-capture-visibility-toggle.md`.
   */
  overlayGetCaptureVisible: "overlay:get-capture-visible",
  overlaySetCaptureVisible: "overlay:set-capture-visible",
  /** main -> renderer, broadcast whenever the override changes. */
  overlayCaptureVisibleChanged: "overlay:capture-visible-changed",
  /**
   * Click-through: `setIgnoreMouseEvents(enabled, { forward: true })` on the
   * overlay window. See `docs/execution-plan.md` Phase 3 and
   * `src/main/overlay/overlay-window.ts`'s `setClickThrough`.
   */
  overlayGetClickThrough: "overlay:get-click-through",
  overlaySetClickThrough: "overlay:set-click-through",
  /** main -> renderer, broadcast on every change — from the renderer or from a global shortcut. */
  overlayClickThroughChanged: "overlay:click-through-changed",
  /** The current, persisted accelerator per action. */
  shortcutsGet: "shortcuts:get",
  /** Rebind one action; persists then re-registers every shortcut. */
  shortcutsUpdate: "shortcuts:update",
  /** Per-action registration result — a binding can fail (malformed, or owned by another app). */
  shortcutsGetStatus: "shortcuts:get-status",
  /** Release every global shortcut — call before a renderer-side key recorder starts listening. */
  shortcutsSuspend: "shortcuts:suspend",
  /** Re-register every shortcut from the current settings — call after suspend, success or not. */
  shortcutsResume: "shortcuts:resume",
  /** main -> renderer, broadcast whenever the persisted bindings change. */
  shortcutsChanged: "shortcuts:changed",
  /** Real, re-read OS permission status for every kind — never a cached assumption. */
  permissionsCheck: "permissions:check",
  /** Prompts if the platform/state allows it, else deep-links System Settings; always returns the re-read status. */
  permissionsRequest: "permissions:request",
  permissionsOpenSettings: "permissions:open-settings",
  /** The `screen`/`getAllDisplays()` picker list for the "capture display" preference (`09` §3). */
  captureListDisplays: "capture:list-displays",
  /**
   * A fresh `desktopCapturer` source (`{ id, name, displayId }`) for the
   * preferred display, resolved right before the renderer starts system-audio
   * acquisition — `desktopCapturer.getSources` is main-process-only since
   * Electron 17, so the renderer cannot call it directly.
   */
  captureGetScreenSource: "capture:get-screen-source",
  /** Which real, documented Electron capability this platform has for system audio — see `src/main/capture/system-audio-strategy.ts`. */
  captureGetSystemAudioStrategy: "capture:get-system-audio-strategy",
  /**
   * The profile editor (`docs/execution-plan.md` Phase 6). Every one of
   * these accepts profile/note *ids* (a slug, a note filename), never a raw
   * filesystem path — `src/main/ipc/profiles.ipc.ts` validates and resolves
   * them through `@invisible-assistant/overlay-core/profile` before ever
   * touching disk.
   */
  profilesList: "profiles:list",
  profilesGet: "profiles:get",
  profilesCreate: "profiles:create",
  /** Writes the whole `profile.md` document as one call — name/model/confidential/instructions never save independently (D30: "an old debounce can erase a newer field"). */
  profilesUpdateDocument: "profiles:update-document",
  profilesUpdateChecklist: "profiles:update-checklist",
  /** Also how a new note is created: pass `expectedRevision: null`. */
  profilesUpdateNote: "profiles:update-note",
  profilesDeleteNote: "profiles:delete-note",
  profilesDelete: "profiles:delete",
  /** The Phase 8/9 seam: always `false` in this build — see `registerProfilesIpc`'s `isSessionActive` parameter. */
  profilesIsLocked: "profiles:is-locked",
  /**
   * The live session thread (`docs/execution-plan.md` Phase 7). There is no
   * real session lifecycle yet (Phase 9) — every event this build produces
   * (currently: manual screenshots only) accumulates in one fixed,
   * placeholder event-log file; see `src/main/thread/session-event-log.ts`.
   */
  threadGetEvents: "thread:get-events",
  /** Captures a still image of the preference-selected display, saves it as a PNG, appends the resulting `screen` event, and returns it (`null` if no screen source is available at all). */
  threadCaptureScreenshot: "thread:capture-screenshot",
  /** main -> renderer, broadcast with the single new event whenever one is appended — this is what "live arrival" means to the renderer's `useThreadEvents` hook. */
  threadEventAppended: "thread:event-appended",
  /**
   * Reads a screenshot PNG referenced by a `screen` event's `imageRef` and
   * returns it as a `data:` URL for `<img src>` — a transient, in-memory
   * convenience for display only. This never touches the event log, which
   * only ever stores the relative path (`docs/progress.md`'s Phase 7 entry).
   */
  threadGetScreenshot: "thread:get-screenshot",
  /** main -> renderer, broadcast when a thread-navigation shortcut fires — see `ThreadNavigateAction`. */
  threadNavigate: "thread:navigate",
  /**
   * The Ask feature (`docs/execution-plan.md` Phase 8; D15's own "single
   * entry point for asking"). `ask:ask` returns an `{askId}` immediately —
   * the real work streams asynchronously over `ask:chunk`, tagged with that
   * id, matching the exact reference-doc flow: a pending row in the
   * renderer, streamed display text, a completed `ask` event persisted only
   * on success (see `src/main/ai/ask-session.ts`).
   */
  askAsk: "ask:ask",
  /** main -> renderer, broadcast for every event `runAsk` yields, tagged with the `askId` `ask:ask` returned. */
  askChunk: "ask:chunk",
  /**
   * Credentials (`docs/execution-plan.md` Phase 8; `09` §6: "the new
   * application should use Electron `safeStorage`... for the key material").
   * `set`/`clear` never return the key itself — only whether one is
   * currently configured, which is all the Settings UI needs to show.
   */
  credentialsGeminiHasKey: "credentials:gemini-has-key",
  credentialsGeminiSetKey: "credentials:gemini-set-key",
  credentialsGeminiClearKey: "credentials:gemini-clear-key",
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
