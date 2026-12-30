/**
 * Every IPC channel the app uses, in one place. The main process registers
 * these names (`src/main/ipc/*`) and the preload bridge (`src/preload`)
 * consumes the very same object, so a typo shows up as a type error rather
 * than a silently dead handler — see `general-knowledge/desktop/ipc-contract.md`,
 * the pattern this file follows.
 */
export const IPC_CHANNELS = {
  appGetVersion: "app:get-version",
  /** Which OS the app is running on, for renderer-side display (e.g. shortcut labels) that must not sniff `navigator.platform`. */
  appGetPlatform: "app:get-platform",
  /**
   * Auto-update (ADR-0061, Kaipu's channel set). `updatesGetStatus` seeds a
   * renderer that mounts after an event fired; `updatesCheck` runs a check now
   * and resolves with the resulting status; `updatesInstall` quits and installs
   * a downloaded build, refused by main while a session runs.
   */
  updatesGetStatus: "updates:get-status",
  updatesCheck: "updates:check",
  updatesInstall: "updates:install",
  /** The third-party notices text (THIRD_PARTY_NOTICES.md plus `licenses/`), or null when missing. */
  noticesGet: "notices:get",
  /** main -> every window, on every update status change. */
  updatesStatusChanged: "updates:status-changed",
  settingsGet: "settings:get",
  settingsUpdate: "settings:update",
  /** main -> renderer, broadcast whenever settings change (e.g. from the tray). */
  settingsChanged: "settings:changed",
  /**
   * "Visible in screen share": whether the app's windows are lifted out of
   * content protection. Never persisted, always hidden on launch. Get and set
   * both answer with the `CaptureVisibilityStatus` main actually applied. See
   * `docs/adr/0066-visible-in-screen-share-is-a-product-mode.md`.
   */
  overlayGetCaptureVisibility: "overlay:get-capture-visibility",
  overlaySetCaptureVisible: "overlay:set-capture-visible",
  /** main -> every window, broadcast with the new `CaptureVisibilityStatus` whenever it changes. */
  overlayCaptureVisibilityChanged: "overlay:capture-visibility-changed",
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
  /** The display picked in the widget for the running session; screenshots follow it. */
  captureSetSessionDisplay: "capture:set-session-display",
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
  /** D30's "the editor is read-only while a session runs" — wired to the real `SessionManager.isSessionActive()` as of Phase 9; see `registerProfilesIpc`'s `isSessionActive` parameter. */
  profilesIsLocked: "profiles:is-locked",
  /**
   * The live session thread (`docs/execution-plan.md` Phase 7, rewired in
   * Phase 9 onto a real per-session folder). Events accumulate in whatever
   * session is currently active (`session:start`/`session:close` below) —
   * `null`/empty when no session is active.
   */
  threadGetEvents: "thread:get-events",
  /** Captures a still image of the preference-selected display, saves it as a PNG, appends the resulting `screen` event, and returns it (`null` if no screen source is available at all). */
  threadCaptureScreenshot: "thread:capture-screenshot",
  /** Captures and saves a screenshot for one Ask without creating a standalone thread event. */
  threadCaptureScreenshotForAsk: "thread:capture-screenshot-for-ask",
  /** main -> renderer, broadcast (no payload) each time a screenshot was actually taken: the rail Capture button, the analyze-screen shortcut and an Ask that attaches the screen all reach it. The rail flashes on it. */
  threadScreenshotCaptured: "thread:screenshot-captured",
  /** main -> renderer, broadcast with the single new event whenever one is appended — this is what "live arrival" means to the renderer's `useThreadEvents` hook. */
  threadEventAppended: "thread:event-appended",
  /**
   * Reads a screenshot PNG referenced by a `screen` event's `imageRef` and
   * returns it as a `data:` URL for `<img src>` — a transient, in-memory
   * convenience for display only. This never touches the event log, which
   * only ever stores the relative path (Phase 7 entry: https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-7--the-live-session-thread).
   */
  threadGetScreenshot: "thread:get-screenshot",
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
   * The Ask cutoff, brokered (spec §7). The composer window owns no capture
   * rigs, so it cannot freeze a cutoff itself: it asks main here, main relays
   * `ask:cutoff-request` to the window that does own capture, and that window
   * answers on `ask:cutoff-reply`. `null` comes back whenever there is
   * honestly nothing to freeze — no session, no capture owner, a capture owner
   * that is not capturing, or no answer within the bounded wait.
   */
  askRequestCutoff: "ask:request-cutoff",
  /** main -> capture owner: mark a cutoff now. Correlated by `requestId`, because `webContents.send` has no return value. */
  askCutoffRequest: "ask:cutoff-request",
  /** capture owner -> main: the cutoff it just froze, or `null` if it holds no run, for that `requestId`. */
  askCutoffReply: "ask:cutoff-reply",
  /**
   * main -> renderer, broadcast when the `askAboutTheCall` global shortcut
   * fires (`CommandOrControl+Return` — `shortcuts.ts`). Carries no payload:
   * the composer window that subscribes calls `ask()` with `question: null`
   * itself, the same call an empty-composer submit would make once one
   * exists. Registering the accelerator and this broadcast channel is this
   * task's scope; a later task adds the subscriber and the handler that
   * actually fires it from `src/main/index.ts`.
   */
  askAboutTheCall: "ask:about-the-call",
  askAnalyzeScreen: "ask:analyze-screen",
  /**
   * renderer (rail's Ask button) -> main: run the same ask the
   * `askAboutTheCall` shortcut runs — a question-less Ask with the call as
   * context — and make sure the panel is on screen to show it.
   */
  askRunAboutTheCall: "ask:run-about-the-call",
  /**
   * Credentials (`docs/execution-plan.md` Phase 8; `09` §6: "the new
   * application should use Electron `safeStorage`... for the key material").
   * `set`/`clear` never return the key itself — only whether one is
   * currently configured, which is all the Settings UI needs to show.
   */
  credentialsGeminiHasKey: "credentials:gemini-has-key",
  credentialsGeminiSetKey: "credentials:gemini-set-key",
  credentialsGeminiClearKey: "credentials:gemini-clear-key",
  /** One minimal real call with the stored key; answers only whether Google accepted it. The key never crosses back. */
  credentialsGeminiVerifyKey: "credentials:gemini-verify-key",
  /** The OpenAI key's counterparts of the four channels above (ADR-0030). */
  credentialsOpenaiHasKey: "credentials:openai-has-key",
  credentialsOpenaiSetKey: "credentials:openai-set-key",
  credentialsOpenaiClearKey: "credentials:openai-clear-key",
  credentialsOpenaiVerifyKey: "credentials:openai-verify-key",
  /** The Anthropic key's counterparts of the same four channels (ADR-0031). */
  credentialsAnthropicHasKey: "credentials:anthropic-has-key",
  credentialsAnthropicSetKey: "credentials:anthropic-set-key",
  credentialsAnthropicClearKey: "credentials:anthropic-clear-key",
  credentialsAnthropicVerifyKey: "credentials:anthropic-verify-key",
  /**
   * Session lifecycle and the post-session digest loop
   * (`docs/execution-plan.md` Phase 9; D17/D24/D26). Replaces Phase 7's
   * single, fixed placeholder event log with a real, closeable per-session
   * folder — `session:start`/`session:close` are this build's own honest
   * "start/close a session" trigger (an explicit UI action: Home's Start
   * button and the session widget's Stop; see the Phase 9
   * entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-9--persistence-and-the-post-session-loop) for the reasoning).
   */
  sessionGetCurrent: "session:get-current",
  sessionStart: "session:start",
  /** Returns instantly regardless of digest latency (D24) — the digest call is fired and not awaited by this handler. */
  sessionClose: "session:close",
  /** Opens the next part of a closed call (ADR-0083); answers `ContinueSessionResult`. Broadcasts `session:changed` like a start. */
  sessionContinue: "session:continue",
  /** main -> renderer, broadcast the instant a session's digest attempt begins. */
  sessionDigestStarted: "session:digest-started",
  /** main -> renderer, broadcast once a digest attempt lands (complete/refused/error/skipped) — see `SessionDigestFinishedPayload`. */
  sessionDigestFinished: "session:digest-finished",
  /** Every stored session's metadata, newest first — the History view's own list. */
  sessionListHistory: "session:list-history",
  /** One stored session's raw events — fed through the exact same `<ThreadView>`/`projectThread` the live view uses (this phase's own "same projection" requirement), never a second rendering path. */
  sessionGetEvents: "session:get-events",
  /** One stored call's own summary text (`sessions/<id>/digest.md`), or `null` when it has none. */
  sessionGetDigest: "session:get-digest",
  /** D24's own "Generate summary" manual retry — any stored session, terminal or not. A `pending`-with-error digest below the cap keeps its attempt count (the retry spends one of the remaining attempts); a terminal or at-cap one is reset first. */
  sessionGenerateDigest: "session:generate-digest",
  /** The bulk counterpart: every session whose digest awaits a retry (`digestAwaitsRetry`) is re-digested one after another. Returns instantly with the ids queued; each outcome arrives via `session:digest-finished`. */
  sessionRedigestFailed: "session:redigest-failed",
  /** Re-summarizes the named calls that need it (a digest awaiting retry, or `complete` with no `digest.md`), one after another on the same runner as `session:redigest-failed`. Returns instantly with the ids queued; outcomes arrive via `session:digest-finished`. */
  sessionResummarize: "session:resummarize",
  /** Moves calls into a thread (`meetingSlug`) or out of every thread (`null`). A call belongs to at most one thread. */
  sessionAssignMeeting: "session:assign-meeting",
  /** Deletes the given stored calls for good. Refuses the whole batch if any is the active session. The renderer confirms first. */
  sessionDelete: "session:delete",
  /** main -> renderer, broadcast after calls were assigned, unassigned or deleted — History re-reads its list. */
  sessionHistoryChanged: "session:history-changed",
  /** Every thread (meeting), oldest first. */
  meetingsList: "meetings:list",
  meetingsCreate: "meetings:create",
  meetingsRename: "meetings:rename",
  /** Removes the thread only; its calls are kept and become unassigned. */
  meetingsDelete: "meetings:delete",
  /** main -> renderer, broadcast after a thread was created, renamed or deleted. */
  meetingsChanged: "meetings:changed",
  /**
   * Scripts (ADR-0090): app-wide Markdown the person reads during a session
   * and the model never reads. The renderer sends filenames, never paths;
   * main validates each one.
   */
  /** Every script, most recently used first. */
  scriptsList: "scripts:list",
  /** One script by filename, or `null`. */
  scriptsGet: "scripts:get",
  /** Creates (`filename: null`) or edits a script; renames when the title changed. */
  scriptsSave: "scripts:save",
  /** Deletes one script. The renderer confirms first. */
  scriptsDelete: "scripts:delete",
  /** The person opened a script in the Script tab: it moves to the top. */
  scriptsMarkUsed: "scripts:mark-used",
  /** main -> renderer, broadcast after any script was created, edited, deleted or opened. */
  scriptsChanged: "scripts:changed",
  /** The Yui account (business/desktop-sign-in-and-entitlements). Current snapshot. */
  accountGet: "account:get",
  /** Opens askyui.app in the browser and waits for `yui://auth/callback`. */
  accountStartSignIn: "account:start-sign-in",
  /** The code the browser page shows, pasted when the `yui://` link did not reach the app. */
  accountUseCode: "account:use-code",
  accountCancelSignIn: "account:cancel-sign-in",
  accountSignOut: "account:sign-out",
  /** Opens a askyui.app page (upgrade, manage). Never a card field in the app. */
  accountOpenWeb: "account:open-web",
  /** main -> all windows, broadcast on every account snapshot change. */
  accountChanged: "account:changed",
  /** Free sessions before a license (ADR-0095): counts and next state, never a claim or account id. */
  freeSessionsGet: "free-sessions:get",
  /** main -> all windows, broadcast whenever the free-sessions view changes. */
  freeSessionsChanged: "free-sessions:changed",
  /** Live transcription (docs/specs/2026-09-04-live-transcription-pipeline-design.md §2). */
  transcriptionSubmitSegment: "transcription:submit-segment",
  transcriptionGetState: "transcription:get-state",
  /** main -> all windows, broadcast on every engine state change. */
  transcriptionStateChanged: "transcription:state-changed",
  /** main -> capture owner: flush open audio through a cutoff (Ask). */
  transcriptionFlushRequest: "transcription:flush-request",
  /** capture owner -> main: the flush's last submitted sequence per channel. */
  transcriptionFlushComplete: "transcription:flush-complete",
  /** capture owner -> main: a segment still open, to decode into a provisional caption. */
  transcriptionSubmitPreview: "transcription:submit-preview",
  /** main -> all windows: a channel's provisional caption, or its removal. */
  transcriptionLiveCaption: "transcription:live-caption",
  /** capture owner -> main: which channels currently have open audio, and real capture errors. */
  transcriptionReportCaptureState: "transcription:report-capture-state",
  /** main -> capture owner: the machine is going to sleep, or woke up a second ago (`powerMonitor`). */
  transcriptionPowerEvent: "transcription:power-event",
  /** renderer -> main: revive a run that is `down` with a new engine generation (ADR-0036). */
  transcriptionRetry: "transcription:retry",
  /** Test/benchmark only — empty unless the replay env vars are set. */
  transcriptionGetReplayFixtures: "transcription:get-replay-fixtures",
  /**
   * Which local transcription engines can actually run on this machine
   * (ADR-0017). Home greys out a choice with this rather than letting a
   * session start and fail on a missing runtime.
   */
  transcriptionEngines: "transcription:engines",
  /**
   * Downloads the transcription checkpoint in-app, all files or none
   * (`parakeet-download.ts`). Takes the catalog id, never a path.
   */
  transcriptionModelDownload: "transcription:model-download",
  transcriptionModelCancel: "transcription:model-cancel",
  /** main -> all windows, on every progress tick of the checkpoint download. */
  transcriptionModelProgressChanged: "transcription:model-progress-changed",
  /** Ask's "recent speech still processing" decision: wait / proceed / cancel. */
  askResolvePending: "ask:resolve-pending",
  /**
   * Ends one in-flight ask on purpose — the composer's own Cancel button,
   * distinct from `ask:resolve-pending`'s "cancel" decision (that one answers
   * a pending-speech question; this one aborts the run itself). Takes the
   * `askId` the run started with; an id for a run that already finished is a
   * no-op, never an error.
   */
  askCancel: "ask:cancel",
  /**
   * The manual Recap job (spec 2026-09-11 §7): `recap:generate` starts one
   * run detached and returns `{ recapId, alreadyRunning }` immediately — a
   * second call while one is already running returns the same id rather
   * than starting a second (single flight, `recap.ipc.ts`). Every event
   * `runRecap` yields is broadcast on `recap:event`, tagged with that id.
   */
  recapGenerate: "recap:generate",
  /** main -> all windows, broadcast for every event `runRecap` yields, tagged with the `recapId` `recap:generate` returned. */
  recapEvent: "recap:event",
  /** Recap's own "recent speech still processing" decision: wait / proceed / cancel — mirrors `askResolvePending`. */
  recapResolvePending: "recap:resolve-pending",
  /** main -> all windows: the current session changed (started or closed) — both session windows' providers follow it without a remount. */
  sessionChanged: "session:changed",
  /** renderer (widget window) -> main: which state the widget is in, so main can size its window to it (spec "Position, size and persistence"). */
  sessionWindowSetLayout: "session-window:set-layout",
  /** The display edge the rail is on — its corners, chevrons and panel icon all depend on it. Read once, then follow the broadcast. */
  sessionWindowGetSide: "session-window:get-side",
  /** main -> all windows: the rail changed edge (a drag snapped it, a shortcut moved it, its display went away). */
  sessionWindowSideChanged: "session-window:side-changed",
  /**
   * renderer (panel window) -> main: the panel's own collapse button was
   * pressed. The panel is an OS window now, so hiding it is `window-router.ts`'s
   * decision and this is how the panel asks for it — the router is the only
   * thing that decides what is on screen, and it is the same call the
   * `togglePanel` shortcut makes.
   */
  panelCollapse: "panel:collapse",
  /** Whether the panel window is on screen right now — the widget lives in a different window from the panel it toggles. */
  panelIsVisible: "panel:is-visible",
  /** main -> all windows, broadcast from the panel window's own `show`/`hide`, whatever caused them. */
  panelVisibilityChanged: "panel:visibility-changed",
  /** Whether the person has moved the panel by hand, so rail changes no longer move it. Read once, then follow the broadcast. */
  panelGetMoved: "panel:get-moved",
  /** main -> all windows: the panel's `moved` flag flipped. */
  panelMovedChanged: "panel:moved-changed",
  /** renderer (panel header's "Return beside rail") -> main: clear `moved` and dock the panel beside the rail again. */
  panelReturnToRail: "panel:return-to-rail",
  /** renderer (rail) -> main: show the panel if it is hidden, then select this tab in it. Never takes focus. */
  panelShowTab: "panel:show-tab",
  /** main -> panel window only: select this tab. The other half of `panel:show-tab`. */
  panelSelectTab: "panel:select-tab",
  /** renderer (panel) -> main: the tab the panel is now showing, reported on every change. */
  panelReportTab: "panel:report-tab",
  /** The tab the panel is showing — the rail highlights its Checklist row while it is the one. */
  panelGetTab: "panel:get-tab",
  /** main -> all windows: the panel's tab changed. */
  panelTabChanged: "panel:tab-changed",
  /** renderer (rail) -> main: open the selector popover for a menu, beside this trigger row. Answers `false` when the click only dismissed that same menu a moment ago. */
  railPopoverOpen: "rail-popover:open",
  /** renderer (rail) -> main: the open menu's content changed (a new level, a device came or went). */
  railPopoverUpdate: "rail-popover:update",
  /** renderer (rail or popover) -> main: close the popover. */
  railPopoverClose: "rail-popover:close",
  /** renderer (popover) -> main: the state to draw, read once on mount; after that follow `rail-popover:state`. */
  railPopoverGetState: "rail-popover:get-state",
  /** main -> popover window only: the state to draw changed. */
  railPopoverState: "rail-popover:state",
  /** renderer (popover) -> main: how tall its content is, so main can size the window and show it. */
  railPopoverReportHeight: "rail-popover:report-height",
  /** renderer (popover) -> main: a row was chosen. Main relays it to the rail and closes the popover. */
  railPopoverSelect: "rail-popover:select",
  /** main -> rail window only: a row was chosen in the popover. */
  railPopoverSelected: "rail-popover:selected",
  /** main -> rail window only: the popover went away, and why. */
  railPopoverClosed: "rail-popover:closed",
  /** renderer (popover) -> main: open the OS sound settings (macOS). */
  railPopoverOpenSoundSettings: "rail-popover:open-sound-settings",
  /** renderer -> main: the session's checklist, seeded from the profile on first read. `null` for a session that does not exist. */
  checklistGet: "checklist:get",
  /** renderer -> main: flips one item's done state; items never move. */
  checklistToggle: "checklist:toggle",
  /** renderer -> main: appends a reminder to the end of the list. */
  checklistAdd: "checklist:add",
  /** main -> all windows, broadcast with the whole list after any change, whoever made it. */
  checklistChanged: "checklist:changed",
  /** renderer -> main: bring the base app forward without ending the session. */
  appShowBase: "app:show-base",
  /** renderer -> main: switch the main window between its normal layout and the fixed-size setup layout (`"setup" | "app"`). */
  mainWindowSetMode: "mainWindow:set-mode",
  /**
   * The model catalog and its on-disk download state
   * (`.superpowers/sdd/2026-09-07-in-app-model-download/task-3-brief.md`).
   * Every id these carry is untrusted renderer input, resolved through
   * `catalogEntry` before it ever becomes a path — see `models.ipc.ts`.
   */
  modelsList: "models:list",
  modelsDownload: "models:download",
  modelsCancel: "models:cancel",
  modelsRemove: "models:remove",
  /** main -> all windows, broadcast on every progress tick of the one live download. */
  modelsProgressChanged: "models:progress-changed",
  /**
   * The language-model catalog's on-disk state (`task-5-brief.md`). Mirrors
   * `modelsList` above, except `list` returns every `LLM_CATALOG` entry
   * including unverified ones (see `LlmModelState`).
   */
  llmModelsList: "llm-models:list",
  /**
   * In-app language-model downloads (roadmap §1, "In-app model downloads
   * with a disk-space check"). Mirrors `modelsDownload`/`modelsCancel`/
   * `modelsProgressChanged` above — same untrusted-id-through-the-catalog
   * discipline, same resumable-`.partial`-then-verify shape
   * (`model-download.ts`, reused rather than duplicated) — with the two
   * differences `llm-models.ipc.ts` documents: only a verified entry with a
   * pinned `source` can be downloaded at all, and the disk-space check
   * (`src/main/models/disk-space.ts`) is rechecked immediately before each
   * download starts, not only when `list()` was last called.
   */
  llmModelsDownload: "llm-models:download",
  llmModelsCancel: "llm-models:cancel",
  /** main -> all windows, broadcast on every progress tick of a live language-model download. */
  llmModelsProgressChanged: "llm-models:progress-changed",
  /**
   * Whether *this build* can actually run local reasoning right now, judged
   * against the persisted selection (the LOCAL model in `AppSettings.answers`) —
   * `reasoning-provider.ts`'s `computeLocalReasoningAvailable`, read fresh on
   * every call. The one real-state check Home's reasoning-mode option and
   * Settings' language-model section both read, so the two can never
   * disagree about whether `local-llama` is actually usable right now.
   */
  llmModelsAvailable: "llm-models:available",
  /**
   * renderer -> main, fire-and-forget (spec 2026-09-12 §3, ADR-0013): a
   * renderer's own `log`/`logError`/window-error record, forwarded so one
   * process (main) owns the one log file. Always `ipcRenderer.send`, never
   * `invoke` — a renderer must never await a log.
   */
  logRecord: "log:record",
  /**
   * Call audio (`call-audio.ts`): the rail window records both voices into
   * `sessions/<id>/audio/`; History reads them back for the Call replay page.
   * Main validates every id and resolves every path; the renderer never sees one.
   */
  /** rail -> main: open a part's files for the active session. Refused for any other session. */
  callAudioBeginPart: "call-audio:begin-part",
  /** rail -> main: bytes for `audio.mka` or `peaks.bin`, appended or at a position. */
  callAudioWrite: "call-audio:write",
  /** rail -> main: the part is finished; writes duration, gaps and sizes into the manifest. */
  callAudioEndPart: "call-audio:end-part",
  /** renderer -> main: a stored call's `manifest.json`, or `null` when it never saved audio. */
  callAudioGetManifest: "call-audio:get-manifest",
  /** renderer -> main: a byte range of a part's file, for the replay engine's on-demand decoding. */
  callAudioRead: "call-audio:read",
  /** renderer -> main: remove a call's audio files for good, keep the transcript. Ask the person first. */
  callAudioDelete: "call-audio:delete",
  /** renderer -> main: save a file the renderer produced (export) where the person picks. */
  callAudioSaveExport: "call-audio:save-export",
  /** main -> all windows: a call's audio manifest changed (finished, deleted, retention). */
  callAudioChanged: "call-audio:changed",
  /** renderer -> main: a stored call's `review.json` (flags and edits), or the empty review. */
  sessionReviewGet: "session:review-get",
  /** renderer -> main: flag/unflag or edit one segment; returns the whole review after the change. */
  sessionReviewPatch: "session:review-patch",
  /**
   * Per-call speaker state (`sessions/<id>/speakers.json`, ADR-0095). Main
   * validates every id and patch; `events.jsonl` is never rewritten.
   */
  /** renderer -> main: the call's speaker sidecar, or an empty one when it has none. */
  sessionSpeakersGet: "session:speakers-get",
  /** renderer -> main: apply one rename/override/merge/unmerge patch; answers the whole sidecar. */
  sessionSpeakersPatch: "session:speakers-patch",
  /** main -> all windows: a call's speaker sidecar changed (payload: session id). */
  sessionSpeakersChanged: "session:speakers-changed",
  /** renderer -> main: recent speaker names from the same Thread and Profile, for rename suggestions. */
  sessionSpeakerSuggestions: "session:speaker-suggestions",
  /**
   * Local diarization models and Stage B re-detection (ADR-0095). The model
   * downloader and the offline re-detection runner register their handlers in
   * later steps; the channels live here from the start so renderer, preload
   * and main share one contract.
   */
  diarizationModelStatus: "diarization:model-status",
  diarizationModelDownload: "diarization:model-download",
  diarizationModelCancel: "diarization:model-cancel",
  /** main -> all windows, on every progress tick of the diarization model download. */
  diarizationModelProgressChanged: "diarization:model-progress-changed",
  diarizationRedetect: "diarization:redetect",
  /**
   * Call recaps (`call-recap.ts`, ADR-0082): the structured recap of a closed
   * call, one file per version under `sessions/<id>/recaps/`. Main validates
   * every id; the renderer never sees a path.
   */
  /** renderer -> main: the recap state and one version (the latest when none is named). */
  callRecapGet: "call-recap:get",
  /** renderer -> main: every version on disk, ascending. */
  callRecapListVersions: "call-recap:list-versions",
  /** renderer -> main: a new version with the current effective engine; refused while one runs. */
  callRecapRegenerate: "call-recap:regenerate",
  /** renderer -> main: queue every pending recap (History opening). */
  callRecapEnsure: "call-recap:ensure",
  /** main -> all windows: a recap run started for a call. */
  callRecapStarted: "call-recap:started",
  /** main -> all windows: a recap run ended, with its outcome. */
  callRecapFinished: "call-recap:finished",
  /** Cloud Sync (docs/features/cloud-sync.md): opt-in profiles, notes, checklists and scripts. */
  syncGetStatus: "sync:get-status",
  /** Opt in or out of future sync. Turning off leaves local files and remote copies untouched. */
  syncSetEnabled: "sync:set-enabled",
  /** Runs one pull/merge/push pass now. */
  syncNow: "sync:now",
  /** Resolves one conflict by keeping this Mac's version or the remote one. */
  syncResolveConflict: "sync:resolve-conflict",
  /** Deletes this account's synced copies on the server; separate from turning sync off. */
  syncDeleteRemote: "sync:delete-remote",
  /** main -> all windows, broadcast whenever sync status or conflicts change. */
  syncChanged: "sync:changed",
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
