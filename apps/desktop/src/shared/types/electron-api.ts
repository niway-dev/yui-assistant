import type { UpdateStatus } from "./updates";
import type { ContinueSessionResult } from "./call-parts";
import type {
  CallAudioBeginPartInput,
  CallAudioBeginPartResult,
  CallAudioEndPartInput,
  CallAudioManifest,
  CallAudioReadInput,
  CallAudioWriteInput,
  SaveExportInput,
  SaveExportResult,
  SessionReview,
  SessionReviewPatch,
} from "./call-audio";
import type {
  CallRecapEnsureResult,
  CallRecapFinishedPayload,
  CallRecapRegenerateResult,
  CallRecapView,
} from "./call-recap";
import type { CaptureVisibilityStatus } from "./capture-visibility";
import type { SessionChecklistSnapshot } from "./checklist";
import type {
  AskCutoffReply,
  AskCutoffRequest,
  AskPendingDecision,
  AskRequest,
  AskStartResult,
  AskStreamEvent,
} from "./ask";
import type {
  CaptureDisplayOption,
  PermissionKind,
  PermissionStatus,
  SystemAudioStrategy,
} from "./capture";
import type {
  CreateProfileInput,
  DeleteProfileInput,
  DeleteProfileNoteInput,
  ProfileChecklistDto,
  ProfileDocumentDto,
  ProfileEditorSnapshotDto,
  ProfileNoteDto,
  ProfileOperationResult,
  ProfileSummaryDto,
  UpdateProfileChecklistInput,
  UpdateProfileDocumentInput,
  UpdateProfileNoteInput,
} from "./profiles";
import type { GeminiKeyVerification } from "./credentials";
import type { RecapGenerateRequest, RecapStartResult, RecapStreamEvent } from "./recap";
import type { LogFields, LogLevel, LogRecord } from "./log";
import type { DownloadOutcome, DownloadProgress, LlmModelState } from "./models";
import type { Platform } from "./platform";
import type { MainWindowMode } from "./main-window-mode";
import type { AppSettings } from "./settings";
import type {
  CurrentSession,
  DigestActionRefusal,
  RedigestFailedResult,
  SessionDigestFinishedPayload,
  SessionSettings,
  SessionSummary,
} from "./session";
import type { MeetingDto } from "./meetings";
import type {
  DeleteScriptInput,
  SaveScriptInput,
  ScriptDto,
  ScriptOperationResult,
} from "./scripts";
import type { AccountSnapshot, AccountWebTarget } from "./account";
import type { FreeSessionsView } from "./free-sessions";
import type { SyncConflictChoice, SyncStatusDto } from "./sync";
import type {
  RailPopoverCloseReason,
  RailPopoverContent,
  RailPopoverOpenRequest,
  RailPopoverSelection,
  RailPopoverState,
} from "./rail-popover";
import type { PanelTab, RailSide, SessionWindowLayout } from "./session-window";
import type { ShortcutAction, ShortcutSettings } from "./shortcuts";
import type { SessionEvent } from "./thread";
import type {
  DiarizationModelState,
  DiarizationRedetectRequest,
  SessionSpeakersPatch,
  SpeakerSuggestionsRequest,
} from "./speakers";
import type { SessionSpeakers } from "@invisible-assistant/overlay-core/speakers";
import type {
  CaptionPreview,
  CaptureCutoff,
  CaptureStateReport,
  FlushComplete,
  FlushRequest,
  LiveCaptionUpdate,
  PowerEvent,
  ReplayFixture,
  SubmitSegmentResult,
  SubmittedSegment,
  TranscriptionEngineOption,
  TranscriptionEngineState,
} from "./transcription";

/**
 * The surface the preload bridge exposes on `window.api`. This is the app's
 * real boundary: the renderer never touches Node or the filesystem — it only
 * calls these methods, and every one is backed by a live handler registered
 * in `src/main/ipc/*` (see `docs/execution-plan.md` Phase 1).
 */
export interface DesktopApi {
  app: {
    getVersion(): Promise<string>;
    /** Shows the main window during a session without ending it (spec "Window lifecycle"). */
    showBase(): Promise<void>;
    /** The real OS platform, from main — `navigator.platform` is deprecated and its values don't match this shape. */
    getPlatform(): Promise<Platform>;
  };
  /** Auto-update (ADR-0061). Inert in an unpackaged app: the status stays `idle`. */
  updates: {
    getStatus(): Promise<UpdateStatus>;
    /** Checks now; resolves with the status unchanged when a check, download or install is already under way. */
    check(): Promise<UpdateStatus>;
    /** Quits and installs a downloaded build. Resolves `false`, doing nothing, while a session runs or no build is ready. */
    install(): Promise<boolean>;
    onStatus(listener: (status: UpdateStatus) => void): () => void;
  };
  /** Third-party notices shown in Settings. */
  notices: {
    /** The full text, or `null` when the notices file cannot be found. */
    get(): Promise<string | null>;
  };
  mainWindow: {
    /** `"setup"`: fixed, centred setup size; `"app"`: previous bounds, minimum size and resizability restored. */
    setMode(mode: MainWindowMode): Promise<void>;
  };
  settings: {
    get(): Promise<AppSettings>;
    /** Merge a partial change; the main process validates and persists it. */
    update(patch: Partial<AppSettings>): Promise<AppSettings>;
    /** Subscribe to changes made outside the renderer. Returns an unsubscribe. */
    onChanged(listener: (settings: AppSettings) => void): () => void;
  };
  overlay: {
    /**
     * "Visible in screen share" (`docs/adr/0066-visible-in-screen-share-is-a-product-mode.md`):
     * whether others can see the app in a screen share or recording right
     * now, as main applied it. Never persisted — always hidden right after
     * launch (unless this build or platform cannot hide at all).
     */
    getCaptureVisibility(): Promise<CaptureVisibilityStatus>;
    /** Asks for the windows to be shown in (or hidden from) captures; answers with the status actually applied. */
    setCaptureVisible(visible: boolean): Promise<CaptureVisibilityStatus>;
    onCaptureVisibilityChanged(listener: (status: CaptureVisibilityStatus) => void): () => void;
    /** Whether mouse clicks currently pass through the overlay to whatever is behind it. */
    getClickThrough(): Promise<boolean>;
    /** Returns the state actually applied (see `setClickThrough` on `OverlayWindow`). */
    setClickThrough(enabled: boolean): Promise<boolean>;
    onClickThroughChanged(listener: (enabled: boolean) => void): () => void;
  };
  shortcuts: {
    get(): Promise<ShortcutSettings>;
    /** Rebind one action; the main process validates, persists, and re-registers every shortcut. */
    update(action: ShortcutAction, accelerator: string): Promise<ShortcutSettings>;
    /** Per-action registration result — a binding that failed to register reads `false`. */
    getStatus(): Promise<Record<ShortcutAction, boolean>>;
    /** Release every global shortcut. Call before a renderer-side key recorder starts listening. */
    suspend(): Promise<void>;
    /** Re-register every shortcut from the current settings. Call after suspend, success or not. */
    resume(): Promise<void>;
    onChanged(listener: (shortcuts: ShortcutSettings) => void): () => void;
  };
  permissions: {
    /** Real, re-read OS status for every kind. Never inferred from a preference. */
    check(): Promise<PermissionStatus>;
    /** Prompts if the platform/state allows a native prompt, else deep-links System Settings; always returns the re-read status. */
    request(kind: PermissionKind): Promise<PermissionStatus>;
    openSystemSettings(kind: PermissionKind): Promise<void>;
  };
  capture: {
    /** The physical-display picker list for the "capture display" preference. */
    listDisplays(): Promise<CaptureDisplayOption[]>;
    /**
     * A fresh `desktopCapturer` source for the given display (or the primary
     * display when `displayId` is omitted) — `null` when no screen source is
     * available at all (e.g. the Screen Recording permission is not granted).
     */
    getScreenSource(
      displayId?: string | null,
    ): Promise<{ id: string; name: string; displayId: string } | null>;
    /** Which real Electron capability this platform has for system audio — see `src/main/capture/system-audio-strategy.ts`. */
    getSystemAudioStrategy(): Promise<SystemAudioStrategy>;
    /**
     * Tells main which display the person picked in the widget for this
     * session (`null` = the primary display). Screenshots and the Windows
     * display-media source follow it instead of the settings default.
     */
    setSessionDisplay(displayId: string | null): Promise<void>;
  };
  /**
   * The profile editor (`docs/execution-plan.md` Phase 6). Every mutating
   * call returns a {@link ProfileOperationResult} rather than throwing on a
   * revision conflict — see `src/shared/types/profiles.ts`'s doc comment for
   * why, and `profile-editor.tsx`'s autosave hook for how the renderer uses
   * `current` to offer reload/copy instead of silently overwriting an
   * external edit (D30).
   */
  profiles: {
    list(): Promise<ProfileSummaryDto[]>;
    /** `null` when no profile exists at that slug. */
    get(slug: string): Promise<ProfileEditorSnapshotDto | null>;
    create(input: CreateProfileInput): Promise<ProfileOperationResult<ProfileDocumentDto>>;
    /** Writes the whole document as one call — see `IPC_CHANNELS.profilesUpdateDocument`'s own comment. */
    updateDocument(
      input: UpdateProfileDocumentInput,
    ): Promise<ProfileOperationResult<ProfileDocumentDto>>;
    updateChecklist(
      input: UpdateProfileChecklistInput,
    ): Promise<ProfileOperationResult<ProfileChecklistDto>>;
    /** Also creates a new note when `expectedRevision` is `null`. */
    updateNote(input: UpdateProfileNoteInput): Promise<ProfileOperationResult<ProfileNoteDto>>;
    deleteNote(input: DeleteProfileNoteInput): Promise<ProfileOperationResult<undefined>>;
    delete(input: DeleteProfileInput): Promise<ProfileOperationResult<undefined>>;
    /** The Phase 8/9 "lock the editor during a live session" seam — always `false` in this build. */
    isLocked(): Promise<boolean>;
  };
  /**
   * The live session thread (`docs/execution-plan.md` Phase 7). Renders
   * `SessionEvent[]` through `@invisible-assistant/overlay-core/thread-view`'s
   * `projectThread` — see `src/renderer/src/features/thread/thread-view.tsx`.
   */
  thread: {
    /** The current session's full event array (empty when no session is active). */
    getEvents(): Promise<SessionEvent[]>;
    /**
     * Captures a still image of the preference-selected display, saves it as
     * a PNG under the screenshots directory, appends the resulting `screen`
     * event to the log, and returns it. `null` when no screen source is
     * available at all (e.g. the Screen Recording permission is not
     * granted) — never a fabricated event.
     */
    captureScreenshot(): Promise<SessionEvent | null>;
    /** Captures an image attachment for one Ask; no standalone `screen` event is written. */
    captureScreenshotForAsk(): Promise<{ imageRef: string } | null>;
    /** Fired each time a screenshot was taken, by any path (button, shortcut, Ask attachment). Carries nothing: it is feedback, not data. */
    onScreenshotCaptured(listener: () => void): () => void;
    /** Fired once per newly appended event — this is "live arrival" from the renderer's point of view. */
    onEventAppended(listener: (event: SessionEvent) => void): () => void;
    /**
     * Reads a screenshot file by its event `imageRef` and returns a `data:`
     * URL for display, or `null` if it cannot be read. Transient/in-memory
     * only — the event log itself never stores this.
     */
    getScreenshot(imageRef: string): Promise<string | null>;
  };
  /**
   * The Ask feature (`docs/execution-plan.md` Phase 8; D15). `ask()` returns
   * an id immediately; the real work streams over `onChunk`, tagged with
   * that id — the renderer's own `use-ask.ts` hook is the one place this
   * surface is consumed, not individual components (`09` §6's own
   * architecture instruction).
   */
  ask: {
    ask(request: AskRequest): Promise<AskStartResult>;
    onChunk(listener: (payload: { askId: string; event: AskStreamEvent }) => void): () => void;
    /** Answers a `context-incomplete` event for that ask. */
    resolvePending(askId: string, decision: AskPendingDecision): Promise<void>;
    /**
     * Ends one in-flight ask on purpose — the composer's Cancel button, not
     * {@link resolvePending}'s "cancel" decision (that one answers a
     * pending-speech question; this one aborts the run itself). An id for a
     * run that already finished is a no-op, never a rejection.
     */
    cancel(askId: string): Promise<void>;
    /**
     * The cutoff for the Ask being activated right now (spec §7), brokered by
     * main from the window that owns capture. The composer window holds no
     * capture rigs of its own, so it can never freeze this itself — it asks,
     * and passes whatever comes back straight into `ask()`. `null` whenever
     * there is honestly nothing to freeze (no session, no capture owner, no
     * answer in time): exactly the value that skips main's barrier.
     */
    requestCaptureCutoff(): Promise<CaptureCutoff | null>;
    /**
     * Capture owner only: main asking this window to freeze a cutoff from its
     * own live rigs. Answer with {@link provideCutoff}, carrying the same
     * `requestId`. A window that owns no run simply does not answer.
     */
    onCutoffRequest(listener: (request: AskCutoffRequest) => void): () => void;
    provideCutoff(reply: AskCutoffReply): Promise<void>;
    /**
     * Fired when the `askAboutTheCall` global shortcut
     * (`CommandOrControl+Return`) is pressed. The subscriber calls `ask()`
     * with `question: null` — main supplies the instruction. No subscriber
     * exists yet; wiring one up is a later task.
     */
    onAskAboutTheCall(listener: () => void): () => void;
    onAnalyzeScreen(listener: () => void): () => void;
    /**
     * The rail's Ask button: runs the same question-less Ask the
     * `askAboutTheCall` shortcut runs, and shows the panel so the answer has
     * somewhere to appear. A no-op with no session.
     */
    runAboutTheCall(): Promise<void>;
  };
  /**
   * The manual Recap job (spec 2026-09-11 §7): `generate()` returns an id
   * immediately — the run itself streams over `onEvent`, tagged with that
   * id, mirroring `ask`'s own shape. A second `generate()` while one is
   * already running returns that same id with `alreadyRunning: true`
   * rather than starting a second (single flight, `recap.ipc.ts`).
   */
  recap: {
    generate(request: RecapGenerateRequest): Promise<RecapStartResult>;
    onEvent(listener: (payload: { recapId: string; event: RecapStreamEvent }) => void): () => void;
    /** Answers a `context-incomplete` event for that recap — mirrors `ask.resolvePending`. */
    resolvePending(recapId: string, decision: AskPendingDecision): Promise<void>;
  };
  /**
   * Live transcription (spec §2). The renderer owns audio and submits closed
   * VAD segments; main owns the whisper-server child and the transcription
   * queue.
   */
  transcription: {
    submitSegment(segment: SubmittedSegment): Promise<SubmitSegmentResult>;
    getState(): Promise<TranscriptionEngineState>;
    onStateChanged(listener: (state: TranscriptionEngineState) => void): () => void;
    onFlushRequest(listener: (request: FlushRequest) => void): () => void;
    flushComplete(reply: FlushComplete): Promise<void>;
    reportCaptureState(report: CaptureStateReport): Promise<void>;
    /** Offers an open segment for a provisional caption. Refused while live captions are off. */
    submitPreview(preview: CaptionPreview): Promise<SubmitSegmentResult>;
    onLiveCaption(listener: (update: LiveCaptionUpdate) => void): () => void;
    /** Revives a session whose transcription is `down`: a new engine generation in the same run (ADR-0036). `false` when nothing was down. */
    retry(): Promise<boolean>;
    /** Sleep and wake from main's `powerMonitor` — see {@link PowerEvent}. Returns an unsubscribe. */
    onPowerEvent(listener: (event: PowerEvent) => void): () => void;
    getReplayFixtures(): Promise<ReplayFixture[]>;
    /** Which local engines are installed — what Home's engine control reads (ADR-0017). */
    engines(): Promise<TranscriptionEngineOption[]>;
    /** Downloads the transcription checkpoint by catalog id — the same outcome shape as `llmModels.download`. */
    downloadModel(modelId: string): Promise<DownloadOutcome>;
    cancelModelDownload(modelId: string): Promise<void>;
    onModelProgress(listener: (progress: DownloadProgress) => void): () => void;
  };
  /**
   * Credentials (`docs/execution-plan.md` Phase 8; `09` §6). The renderer
   * never receives the key itself back — only whether one is configured.
   */
  credentials: {
    geminiHasKey(): Promise<boolean>;
    geminiSetKey(apiKey: string): Promise<void>;
    geminiClearKey(): Promise<void>;
    /** One minimal real call with the stored key (a fraction of a cent). `ok: false` carries Google's own message, or the app's one line when no key is stored. */
    geminiVerifyKey(): Promise<GeminiKeyVerification>;
    openaiHasKey(): Promise<boolean>;
    openaiSetKey(apiKey: string): Promise<void>;
    openaiClearKey(): Promise<void>;
    /** The same one minimal real call, against OpenAI's default model (ADR-0030). */
    openaiVerifyKey(): Promise<GeminiKeyVerification>;
    anthropicHasKey(): Promise<boolean>;
    anthropicSetKey(apiKey: string): Promise<void>;
    anthropicClearKey(): Promise<void>;
    /** The same one minimal real call, against Anthropic's default model with a tiny output ceiling (ADR-0031). */
    anthropicVerifyKey(): Promise<GeminiKeyVerification>;
  };
  /**
   * Session lifecycle and the post-session digest loop
   * (`docs/execution-plan.md` Phase 9; D17/D24/D26). `start`/`close` are this
   * build's own explicit trigger for a real, closeable per-session folder —
   * see the Phase 9 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-9--persistence-and-the-post-session-loop) for the full scope note. `close`
   * resolves instantly regardless of digest latency; the digest itself
   * reports its own progress via `onDigestStarted`/`onDigestFinished`.
   */
  session: {
    /** `null` when no session is currently active. */
    getCurrent(): Promise<CurrentSession | null>;
    /** `settings` omitted → main uses the global defaults (older callers and tests). */
    start(profileSlug: string, settings?: SessionSettings): Promise<{ sessionId: string }>;
    /** `null` when no session was active to close. */
    close(): Promise<{ sessionId: string } | null>;
    /** Opens the next part of a closed call (ADR-0083) and shows the rail, like `start`. A refusal is an answer, not a rejection. */
    continue(sessionId: string): Promise<ContinueSessionResult>;
    onDigestStarted(listener: (sessionId: string) => void): () => void;
    onDigestFinished(listener: (payload: SessionDigestFinishedPayload) => void): () => void;
    /** Every stored session, newest first — the History view's own list. */
    listHistory(): Promise<SessionSummary[]>;
    /**
     * One stored session's raw events, for the History detail view to feed
     * into the exact same `<ThreadView>`/`projectThread` the live view uses
     * — this phase's own "same projection as the live view" requirement.
     */
    getEvents(sessionId: string): Promise<SessionEvent[]>;
    /** One stored call's own summary text, or `null` when it has none (not summarized yet, failed, refused, or summarized before per-call summaries were kept). */
    getDigest(sessionId: string): Promise<string | null>;
    /** D24's own "Generate summary" manual retry — outcome arrives via `onDigestFinished`. Also History's "Retry summary" for a `pending`-with-error digest, which spends one of the remaining attempts rather than resetting the count. `refused` when free sessions refuse the manual run. */
    generateDigest(sessionId: string): Promise<DigestActionRefusal>;
    /** Re-digests every session `digestAwaitsRetry` selects, one at a time. Resolves instantly with the ids queued; each outcome arrives via `onDigestFinished`. */
    redigestFailed(): Promise<RedigestFailedResult>;
    /** "Summarize again" / "Summarize missing": re-summarizes the named calls that need it (awaiting retry, or complete with no summary file), one at a time. Resolves instantly with the ids queued; each outcome arrives via `onDigestFinished`. */
    resummarize(sessionIds: string[]): Promise<RedigestFailedResult>;
    /** main -> all windows: the current session changed (started or closed) — the session window's provider follows it without a remount. */
    onChanged(listener: (session: CurrentSession | null) => void): () => void;
    /** Puts the calls in a thread, or in none when `meetingSlug` is `null`. Rejects an unknown call or thread; nothing is changed then. */
    assignMeeting(sessionIds: string[], meetingSlug: string | null): Promise<void>;
    /** Deletes the calls permanently. Rejects the whole batch (deleting nothing) if one is the active session or an id is malformed. Ask the person first. */
    delete(sessionIds: string[]): Promise<void>;
    /** main -> all windows: calls were assigned, unassigned or deleted — re-read `listHistory()`. */
    onHistoryChanged(listener: () => void): () => void;
  };
  /** Threads that group calls in History. Deleting one never deletes a call. */
  meetings: {
    list(): Promise<MeetingDto[]>;
    create(name: string): Promise<MeetingDto>;
    rename(slug: string, name: string): Promise<MeetingDto>;
    delete(slug: string): Promise<void>;
    /** main -> all windows: a thread was created, renamed or deleted — re-read `list()`. */
    onChanged(listener: () => void): () => void;
  };
  /** App-wide scripts (ADR-0090): read by the person during a session, never sent to the model. */
  scripts: {
    /** Most recently used first. */
    list(): Promise<ScriptDto[]>;
    get(filename: string): Promise<ScriptDto | null>;
    save(input: SaveScriptInput): Promise<ScriptOperationResult<ScriptDto>>;
    delete(input: DeleteScriptInput): Promise<ScriptOperationResult<undefined>>;
    /** The person opened it in the Script tab; it moves to the top of every list. */
    markUsed(filename: string): Promise<void>;
    /** main -> all windows: a script was created, edited, deleted or opened — re-read `list()`. */
    onChanged(listener: () => void): () => void;
  };
  /**
   * The Yui account. Sign-in and every payment happen on askyui.app in the
   * browser; the app only shows state. The session token stays in main and
   * never crosses this bridge.
   */
  account: {
    get(): Promise<AccountSnapshot>;
    startSignIn(): Promise<AccountSnapshot>;
    /** `code` is the value the browser page shows; main validates it, the renderer never decodes it. */
    useCode(code: string): Promise<AccountSnapshot>;
    cancelSignIn(): Promise<AccountSnapshot>;
    signOut(): Promise<AccountSnapshot>;
    openWeb(target: AccountWebTarget): Promise<void>;
    onChanged(listener: (snapshot: AccountSnapshot) => void): () => void;
  };
  /**
   * Free sessions before a license (ADR-0095). Main owns the ledger and the
   * account trial; the renderer reads counts and the state the next action
   * would meet, and follows changes. No claim id, account id or token crosses.
   */
  freeSessions: {
    get(): Promise<FreeSessionsView>;
    onChanged(listener: (view: FreeSessionsView) => void): () => void;
  };
  /**
   * The widget window's own layout state (spec "Position, size and
   * persistence"). `setLayout` is one-way — main sizes the OS window from it
   * but never reports the size back.
   */
  sessionWindow: {
    setLayout(layout: SessionWindowLayout): Promise<void>;
    /** The display edge the rail is on. */
    getSide(): Promise<RailSide>;
    onSideChanged(listener: (side: RailSide) => void): () => void;
  };
  /**
   * The panel window (spec "Two windows, both protected"). `collapse()` asks
   * main to hide it — the panel never hides itself, because which window is
   * on screen is the router's single decision
   * (`src/main/windows/window-router.ts`). `isVisible`/`onVisibilityChanged`
   * are how the *widget's* window learns what its panel toggle should say,
   * now that the thing it toggles is a different window.
   */
  panel: {
    collapse(): Promise<void>;
    isVisible(): Promise<boolean>;
    onVisibilityChanged(listener: (visible: boolean) => void): () => void;
    /** Whether the person placed the panel by hand — then it stays where they left it and the header offers "Return beside rail". */
    getMoved(): Promise<boolean>;
    onMovedChanged(listener: (moved: boolean) => void): () => void;
    /** Clears `moved` and docks the panel beside the rail again. */
    returnToRail(): Promise<void>;
    /** Shows the panel if it is hidden (without taking focus) and selects `tab` in it. */
    showTab(tab: PanelTab): Promise<void>;
    /** Panel window only: main asks it to select a tab. */
    onSelectTab(listener: (tab: PanelTab) => void): () => void;
    /** The panel reports the tab it is showing; main rebroadcasts it. */
    reportTab(tab: PanelTab): Promise<void>;
    getTab(): Promise<PanelTab>;
    onTabChanged(listener: (tab: PanelTab) => void): () => void;
  };
  /**
   * The rail's microphone and screenshot-display menus, drawn in a small
   * protected window of their own beside the rail (spec: the rail window is
   * too narrow to hold them and a native menu is not capture-protected).
   * The rail's renderer owns the data and sends it; main owns where the
   * window goes, so the rail only reports its trigger row's rectangle.
   */
  railPopover: {
    /** Rail: open the menu beside the trigger. `false` when the click only dismissed that same menu a moment ago, so the trigger stays closed. */
    open(request: RailPopoverOpenRequest): Promise<boolean>;
    /** Rail: the open menu's content changed. */
    update(content: RailPopoverContent): Promise<void>;
    /** Rail or popover: close it. */
    close(reason?: "escape" | "request"): Promise<void>;
    /** Popover: the state to draw now, `null` while closed. */
    getState(): Promise<RailPopoverState | null>;
    onState(listener: (state: RailPopoverState | null) => void): () => void;
    /** Popover: its content's height in CSS pixels. */
    reportHeight(height: number): Promise<void>;
    /** Popover: a row was chosen. */
    select(selection: RailPopoverSelection): Promise<void>;
    /** Rail: a row was chosen in the popover. */
    onSelected(listener: (selection: RailPopoverSelection) => void): () => void;
    /** Rail: the popover is gone, and why. */
    onClosed(listener: (reason: RailPopoverCloseReason) => void): () => void;
    /** Popover: opens the OS sound settings. */
    openSoundSettings(): Promise<void>;
  };
  /**
   * The session's checklist: the profile's lines plus the reminders added
   * during the call, with each item's done state. Main owns it and writes it
   * into the session's own folder; every call resolves to the whole list, and
   * `onChanged` carries the whole list to every window after any change.
   * `get` is `null` for a session that does not exist.
   */
  checklist: {
    get(sessionId: string): Promise<SessionChecklistSnapshot | null>;
    toggle(sessionId: string, itemId: string): Promise<SessionChecklistSnapshot | null>;
    add(sessionId: string, text: string): Promise<SessionChecklistSnapshot | null>;
    onChanged(listener: (snapshot: SessionChecklistSnapshot) => void): () => void;
  };
  /**
   * The language-model catalog (`task-5-brief.md`) plus its in-app download
   * surface (roadmap §1). `list` returns every `LLM_CATALOG` entry,
   * verified or not — the control draws an unverified one disabled rather
   * than hiding it. `download`/`cancel` take a catalog *id*, never a path —
   * the same discipline `models.download`/`models.cancel` document, for the
   * same reason (`src/main/ipc/llm-models.ipc.ts`).
   */
  llmModels: {
    list(): Promise<LlmModelState[]>;
    /**
     * Whether *this build* can actually run local reasoning right now,
     * judged against the persisted selection — the same real state the
     * reasoning-mode option on Home reads. Re-read on every call, never
     * cached, matching `computeLocalReasoningAvailable`'s own contract.
     */
    available(): Promise<boolean>;
    download(modelId: string): Promise<DownloadOutcome>;
    cancel(modelId: string): Promise<void>;
    onProgress(listener: (progress: DownloadProgress) => void): () => void;
  };
  /**
   * Forwards this renderer's own structured log records to main, which owns
   * the one log file (spec 2026-09-12 §3, ADR-0013). Fire-and-forget by
   * design: `record` returns `void`, not a `Promise`, so nothing here can
   * ever be awaited.
   */
  log: {
    record(input: {
      level: LogLevel;
      event: string;
      fields?: LogFields;
      err?: LogRecord["err"];
    }): void;
  };
  /**
   * Call audio (`call-audio.ts`). The rail window is the only writer, for the
   * active session only; any window may read a stored call's audio.
   */
  callAudio: {
    beginPart(input: CallAudioBeginPartInput): Promise<CallAudioBeginPartResult>;
    write(input: CallAudioWriteInput): Promise<void>;
    endPart(input: CallAudioEndPartInput): Promise<void>;
    /** `null` when the call never saved audio. */
    getManifest(sessionId: string): Promise<CallAudioManifest | null>;
    /** Fewer bytes than asked at the end of the file; empty past it. */
    read(input: CallAudioReadInput): Promise<Uint8Array>;
    /** Removes the audio files, keeps transcript and summary. Ask the person first. */
    delete(sessionId: string): Promise<void>;
    /** Opens a save dialog and writes the bytes. `savedTo: null` when cancelled or refused (`refused`: a session is running). */
    saveExport(input: SaveExportInput): Promise<SaveExportResult>;
    /** main -> all windows: a call's manifest changed. */
    onChanged(listener: (sessionId: string) => void): () => void;
  };
  /** A person's corrections to a stored transcript (`review.json`); the event log is never rewritten. */
  sessionReview: {
    get(sessionId: string): Promise<SessionReview>;
    patch(input: SessionReviewPatch): Promise<SessionReview>;
  };
  /** Per-call speaker labels, overrides and merges (`speakers.json`, ADR-0095). */
  sessionSpeakers: {
    get(sessionId: string): Promise<SessionSpeakers>;
    /** Applies one rename/override/merge/unmerge patch and returns the whole sidecar. */
    patch(input: SessionSpeakersPatch): Promise<SessionSpeakers>;
    /** Recent speaker names from the same Thread/Profile for quick rename pills. */
    suggestions(request: SpeakerSuggestionsRequest): Promise<string[]>;
    /** main -> all windows: a call's speaker sidecar changed (payload: session id). */
    onChanged(listener: (sessionId: string) => void): () => void;
  };
  /** Local speaker diarization (ADR-0095): pinned models and Stage B re-detection. */
  diarization: {
    modelStatus(): Promise<DiarizationModelState>;
    /** Downloads both pinned model files; the same outcome shape as `transcription.downloadModel`. */
    downloadModel(): Promise<DownloadOutcome>;
    cancelModelDownload(): Promise<void>;
    onModelProgress(listener: (progress: DownloadProgress) => void): () => void;
    /** Asks main to re-run offline speaker detection for a stored call. */
    redetect(request: DiarizationRedetectRequest): Promise<void>;
  };
  /** The structured recap of a closed call (ADR-0082), beside the digest. */
  callRecap: {
    /** The state and one version: the latest when `version` is left out. */
    get(sessionId: string, version?: number): Promise<CallRecapView>;
    listVersions(sessionId: string): Promise<number[]>;
    /** A new version with the current effective engine; `started: false` while one is queued or running. */
    regenerate(sessionId: string): Promise<CallRecapRegenerateResult>;
    /** Queues every pending recap, or only those of the named calls. */
    ensure(sessionIds?: string[]): Promise<CallRecapEnsureResult>;
    onStarted(listener: (sessionId: string) => void): () => void;
    onFinished(listener: (payload: CallRecapFinishedPayload) => void): () => void;
  };
  /**
   * Cloud Sync (docs/features/cloud-sync.md): optional opt-in sync for profiles, notes,
   * checklists and scripts. Off by default; sessions, recaps, audio,
   * screenshots, history.md and API keys never sync. Traffic is HTTPS and
   * Convex stores documents encrypted at rest, but this is not end-to-end
   * encryption.
   */
  sync: {
    getStatus(): Promise<SyncStatusDto>;
    setEnabled(enabled: boolean): Promise<SyncStatusDto>;
    syncNow(): Promise<SyncStatusDto>;
    resolveConflict(conflictId: string, choice: SyncConflictChoice): Promise<SyncStatusDto>;
    deleteRemote(): Promise<SyncStatusDto>;
    /** main -> all windows whenever status or conflicts change. */
    onChanged(listener: (status: SyncStatusDto) => void): () => void;
  };
}
