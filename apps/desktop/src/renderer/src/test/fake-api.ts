import {
  STOPPED_HEALTH,
  type TranscriptionHealth,
} from "@invisible-assistant/overlay-core/transcription-health";

const SIGNED_OUT_ACCOUNT: AccountSnapshot = {
  state: { status: "signed-out", lastFailure: null },
  canKeepSignIn: true,
};

const DEFAULT_FREE_SESSIONS: FreeSessionsView = {
  local: { used: 0, included: 3 },
  account: null,
  enforcement: "soft",
  next: "open",
  canSignIn: true,
};

/** The one pasted code `account.useCode()` of the fake accepts; any other ends as `invalid-code`. */
export const FAKE_VALID_CODE = "valid-code";

/**
 * The health main would derive for a bare engine status, so a test that only
 * says `status: "ready"` reads as a live session — what it always meant.
 */
function healthForStatus(status: TranscriptionEngineState["status"]): TranscriptionHealth {
  const live = {
    ...STOPPED_HEALTH,
    channels: { mic: "live", system: "live" },
  } as const;
  switch (status) {
    case "preparing":
      return { ...live, state: "starting" };
    case "ready":
      return { ...live, state: "live" };
    case "error":
      return {
        ...live,
        state: "down",
        reason: "engine-crashed",
        action: "retry-engine",
      };
    default:
      return STOPPED_HEALTH;
  }
}
import { deriveProfileSlug } from "@invisible-assistant/overlay-core/profile";
import {
  PARAKEET_CATALOG,
  parakeetTotalBytes,
  SHORTCUT_DEFINITIONS,
  type AppSettings,
  type ProfileAudioSaving,
  type MainWindowMode,
  type AskCutoffReply,
  type AskCutoffRequest,
  type AccountSnapshot,
  type MeetingDto,
  type SaveScriptInput,
  type ScriptDto,
  type SyncConflictChoice,
  type SyncStatusDto,
  type AskPendingDecision,
  type AskRequest,
  type AskStreamEvent,
  type CaptureCutoff,
  type CaptureDisplayOption,
  type CaptionPreview,
  type CaptureStateReport,
  type CaptureVisibilityStatus,
  type ChecklistItem,
  type CreateProfileInput,
  type DeleteProfileInput,
  type DeleteProfileNoteInput,
  DEFAULT_LLM_MODEL_ID,
  digestAwaitsRetry,
  type DesktopApi,
  emptySessionReview,
  type CallAudioManifest,
  type SaveExportInput,
  type SaveExportResult,
  type SessionReview,
  type SessionReviewPatch,
  type DiarizationModelState,
  type DiarizationRedetectRequest,
  type SessionSpeakers,
  type SessionSpeakersPatch,
  type SpeakerSuggestionsRequest,
  applySpeakerPatch,
  emptySessionSpeakers,
  type CallRecapFile,
  type CallRecapFinishedPayload,
  type CallRecapState,
  type DownloadOutcome,
  type DownloadProgress,
  type FlushComplete,
  type FlushRequest,
  type FreeSessionsRefusal,
  type FreeSessionsView,
  type RefusedSession,
  type LiveCaptionUpdate,
  type PowerEvent,
  type LlmModelState,
  type LogFields,
  type LogLevel,
  type LogRecord,
  type PermissionStatus,
  type Platform,
  type ProfileDocumentDto,
  type ProfileEditorSnapshotDto,
  type ProfileNoteDto,
  type ProfileOperationResult,
  type ProfileSummaryDto,
  type RecapGenerateRequest,
  type RecapStreamEvent,
  type SessionChecklistSnapshot,
  type ContinueSessionResult,
  type CurrentSession,
  type DigestRunOutcome,
  type ReplayFixture,
  type TranscriptionEngineOption,
  type SessionDigestFinishedPayload,
  type SessionEvent,
  type SessionSettings,
  type SessionSummary,
  type PanelTab,
  type RailPopoverCloseReason,
  type RailPopoverContent,
  type RailPopoverOpenRequest,
  type RailPopoverSelection,
  type RailPopoverState,
  type RailSide,
  type SessionWindowLayout,
  type ShortcutAction,
  type ShortcutSettings,
  type SubmittedSegment,
  type SystemAudioStrategy,
  type TranscriptionEngineState,
  type TranscriptionModelState,
  pickAllowedSettingsFields,
  type UpdateProfileChecklistInput,
  type UpdateProfileDocumentInput,
  type UpdateProfileNoteInput,
  type GeminiKeyVerification,
  type UpdateStatus,
} from "@shared/types";

/** A plausible default binding set for tests — any fixed accelerator per action works; nothing here reads a real platform. */
const DEFAULT_SHORTCUTS: ShortcutSettings = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, definition.macAccelerator]),
) as ShortcutSettings;

const DEFAULT_STATUS: Record<ShortcutAction, boolean> = Object.fromEntries(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.action, true]),
) as Record<ShortcutAction, boolean>;

/**
 * An in-memory stand-in for the preload bridge.
 *
 * The renderer's only dependency is `window.api`, so faking that one object is
 * enough to test every screen without Electron or IPC.
 */
const DEFAULT_PERMISSION_STATUS: PermissionStatus = {
  microphone: "granted",
  screen: "granted",
};

const DEFAULT_DISPLAYS: CaptureDisplayOption[] = [
  {
    id: "1",
    label: "Display 1 (1920×1080)",
    isPrimary: true,
    width: 1920,
    height: 1080,
    name: "Display 1",
    scaleFactor: 1,
    internal: false,
  },
];

/** What `installFakeApi` completes a seeded `currentSession` with, and what `session.start()` uses when no `settings` argument is passed — mirrors `AppSettings`' own defaults above. */
const DEFAULT_SESSION_SETTINGS: SessionSettings = {
  audioMode: "both",
  captureDisplayId: null,
  transcriptionMode: "local-parakeet",
  answers: {
    version: 1,
    tier: "BYOK",
    vendor: "GEMINI",
    modelId: "gemini-3.8-flash",
    localModelId: DEFAULT_LLM_MODEL_ID,
  },
};

/** `CurrentSession.startedAt` for every seeded/started fake session — fixed and arbitrary, just far enough in the past to read as "real" in a widget timer. */
const DEFAULT_SESSION_STARTED_AT = 1_700_000_000_000;

/**
 * What `ask.requestCaptureCutoff()` brokers back while a session is running —
 * a plausible mid-run freeze, the mic a few seconds in and system audio silent
 * so far. The exact numbers are arbitrary; that it is *not null* is the point,
 * because that is the whole difference between waiting for recent speech and
 * skipping the barrier.
 */
const DEFAULT_CAPTURE_CUTOFF: CaptureCutoff = {
  atEpochMs: DEFAULT_SESSION_STARTED_AT + 30_000,
  lastFrameIndexByChannel: { mic: 1500, system: -1 },
};

interface FakeProfileRecord {
  document: ProfileDocumentDto;
  notes: ProfileNoteDto[];
  checklistText: string;
  checklistRevision: string | null;
}

/**
 * A test's shorthand for one `llmModels.list()` row — `engineReady`,
 * `progress` and `diskCheck` are completed with defaults (engine present,
 * nothing downloading, nothing required) when a test omits them, the same
 * way `currentSession` is completed with `DEFAULT_SESSION_SETTINGS` above.
 * Most tests care only about `entry`/`onDisk`/`ready`, seeded long before
 * this task's download surface existed — this keeps every one of them
 * compiling unchanged.
 */
export type LlmModelSeed = Omit<
  LlmModelState,
  "engineReady" | "progress" | "diskCheck" | "suggested" | "machineMemoryBytes"
> &
  Partial<
    Pick<
      LlmModelState,
      "engineReady" | "progress" | "diskCheck" | "suggested" | "machineMemoryBytes"
    >
  >;

/** The fake machine's memory unless a seed says otherwise: 24 GB, so no seeded tier reads as too big. */
export const FAKE_MACHINE_MEMORY_BYTES = 24 * 1024 ** 3;

function completeLlmModelSeed(seed: LlmModelSeed): LlmModelState {
  return {
    engineReady: true,
    progress: null,
    diskCheck: null,
    suggested: false,
    machineMemoryBytes: FAKE_MACHINE_MEMORY_BYTES,
    ...seed,
  };
}

/**
 * A test's shorthand for one `transcription.engines()` row — `model` is
 * completed from `installed` when omitted (on disk when installed, engine
 * present, room to download), so tests that only care whether an engine can
 * run keep saying just that.
 */
export type TranscriptionEngineSeed = Omit<TranscriptionEngineOption, "model"> & {
  model?: Partial<TranscriptionModelState>;
};

function completeTranscriptionEngineSeed(seed: TranscriptionEngineSeed): TranscriptionEngineOption {
  const bytes = parakeetTotalBytes(PARAKEET_CATALOG);
  return {
    ...seed,
    model: {
      id: PARAKEET_CATALOG.id,
      bytes,
      onDisk: seed.installed,
      engineReady: true,
      progress: null,
      diskCheck: seed.installed
        ? null
        : { requiredBytes: bytes, freeBytes: 50 * 1024 ** 3, fits: true },
      ...seed.model,
    },
  };
}

export interface FakeProfileSeed {
  name: string;
  confidential?: boolean;
  model?: string;
  icon?: string;
  audioSaving?: ProfileAudioSaving;
  instructions?: string;
  notes?: { filename: string; content: string }[];
  checklistText?: string;
}

export function installFakeApi(
  initial: {
    settings?: Partial<AppSettings>;
    version?: string;
    /** What `notices.get()` resolves with; `null` means the file is missing. */
    noticesText?: string | null;
    /** Seeds `updates.getStatus()`. Defaults to `idle`, what an unpackaged build reports. */
    updateStatus?: UpdateStatus;
    /** Defaults to `"mac"`, matching the fake's default macOS-accelerator shortcut set above. */
    platform?: Platform;
    captureVisible?: boolean;
    /** Defaults to `true`. `false` stands for a build or platform that cannot hide: every status then says visible. */
    canHideFromCapture?: boolean;
    clickThrough?: boolean;
    shortcuts?: Partial<ShortcutSettings>;
    shortcutStatus?: Partial<Record<ShortcutAction, boolean>>;
    permissionStatus?: Partial<PermissionStatus>;
    systemAudioStrategy?: SystemAudioStrategy;
    displays?: CaptureDisplayOption[];
    screenSource?: { id: string; name: string; displayId: string } | null;
    profiles?: FakeProfileSeed[];
    /** Every mutating profiles.* call fails with this "locked" result when set — the Phase 8/9 seam's fake-side counterpart. */
    profilesLocked?: boolean;
    /** Seeds `thread.getEvents()` — the fake's stand-in for "whatever the placeholder event log currently holds". */
    threadEvents?: SessionEvent[];
    /** What `thread.captureScreenshot()` resolves to, and appends+broadcasts, on every call. `null` simulates "no screen source available". Defaults to a fresh `screen` event each call. */
    threadCaptureResult?: SessionEvent | null;
    /** Auto-delivered (asynchronously, matching real IPC timing) after every `ask.ask()` call, tagged with that call's askId. Defaults to a single `done` event with a fake answer. Set `[]` and drive `emitAskChunk` manually for finer control. */
    askEvents?: AskStreamEvent[];
    /** Auto-delivered (asynchronously, matching real IPC timing) after every `recap.generate()` call, tagged with that call's recapId. Defaults to a single `done` event. */
    recapEvents?: RecapStreamEvent[];
    /** When given, emitted as a `recap` event through `state.emitThreadEvent` right after `recapEvents` finishes — the fake's stand-in for `runRecap`'s own durable persistence. */
    recapResult?: SessionEvent;
    /** What `recap.generate()` reports back as `alreadyRunning` — the single-flight slot already held by another run. Defaults to `false`. */
    recapAlreadyRunning?: boolean;
    geminiHasKey?: boolean;
    openaiHasKey?: boolean;
    anthropicHasKey?: boolean;
    /** What `credentials.geminiVerifyKey()` answers while a key is set. Defaults to a success naming `gemini-3.8-flash`; with no key set the fake answers the same "no key stored" line main does. */
    geminiVerifyResult?: GeminiKeyVerification;
    /**
     * Seeds `session.getCurrent()` — omitted (default) means no session is
     * active yet. `startedAt`/`settings` are optional here: most tests only
     * care about `sessionId`/`profileSlug`, so any field left out is
     * completed with `DEFAULT_SESSION_STARTED_AT`/`DEFAULT_SESSION_SETTINGS`.
     */
    currentSession?: Partial<CurrentSession> & {
      sessionId: string;
      profileSlug: string;
    };
    /** Seeds `account.get()`. Defaults to signed out. */
    account?: AccountSnapshot;
    /** Seeds `freeSessions.get()`. Defaults to an empty local pool and an open next state. */
    freeSessions?: FreeSessionsView;
    /** What `session.generateDigest()` reports as refused by free sessions. */
    generateDigestRefusal?: FreeSessionsRefusal;
    /** Refused sessions `session.redigestFailed()` reports without queueing them. */
    redigestRefused?: RefusedSession[];
    /** Refused sessions `session.resummarize()` reports without queueing them. */
    resummarizeRefused?: RefusedSession[];
    /** What `callRecap.regenerate()` reports as refused by free sessions. */
    callRecapRegenerateRefusal?: FreeSessionsRefusal;
    /** Seeds `sync.getStatus()`. Defaults to signed out/unavailable and off. */
    syncStatus?: Partial<SyncStatusDto>;
    /** Seeds `session.listHistory()` — the History view's own list. */
    sessionHistory?: SessionSummary[];
    /** Seeds `meetings.list()` — the threads History groups calls into. */
    meetings?: MeetingDto[];
    /** Seeds `scripts.list()`; listed most recently used first, like main does. */
    scripts?: ScriptDto[];
    /** Seeds `session.getEvents(sessionId)` per session id — the History detail view's own events. */
    sessionEventsBySessionId?: Record<string, SessionEvent[]>;
    /** Seeds `session.getDigest(sessionId)` per session id — a call's own summary text. */
    sessionDigestBySessionId?: Record<string, string>;
    /** What `session.close()` auto-delivers via `onDigestStarted`/`onDigestFinished`, matching real "detached, reports back later" timing. Defaults to a `complete` outcome. */
    digestOutcome?: DigestRunOutcome;
    /** What `session.continue(id)` answers (ADR-0083). Default: `ok` for a call in `sessionHistory`, which becomes current as its next part; `not-found` otherwise. */
    continueResult?: ContinueSessionResult;
    /** Seeds `transcription.getState()`/`onStateChanged`, merged over the default idle state. */
    transcriptionState?: Partial<TranscriptionEngineState>;
    /** Seeds `transcription.getReplayFixtures()`. Defaults to none, matching the real "empty unless the replay env vars are set" contract. */
    replayFixtures?: ReplayFixture[];
    /** Seeds `transcription.engines()`. Defaults to the local engine installed. */
    transcriptionEngines?: TranscriptionEngineSeed[];
    /** What `transcription.downloadModel()` resolves with. Defaults to `{ status: "done" }`. */
    transcriptionModelDownloadOutcome?: DownloadOutcome;
    /** Seeds the checklist of the seeded `currentSession`. Left out, a session's checklist is seeded from its profile's `checklistText` lines on first read, like main does. */
    checklistItems?: ChecklistItem[];
    /** Seeds `panel.isVisible()` — whether the panel *window* is on screen. Defaults to hidden, which is what it is before a session starts. */
    panelVisible?: boolean;
    /** Seeds `sessionWindow.getSide()` — the display edge the rail is on. Defaults to the right, the rail's own default. */
    railSide?: RailSide;
    /** Seeds `panel.getMoved()`. Defaults to false: the panel sits beside the rail. */
    panelMoved?: boolean;
    /** Seeds `panel.getTab()`. Defaults to the panel's own first tab, Thread. */
    panelTab?: PanelTab;
    /** Seeds `callAudio.getManifest(sessionId)` per session id. Left out, no call has audio. */
    callAudioManifests?: Record<string, CallAudioManifest>;
    /** Seeds `callAudio.read()`: each call's part-1 files, by file kind. */
    callAudioFiles?: Record<string, { audio?: Uint8Array; peaks?: Uint8Array }>;
    /** What `callAudio.saveExport()` answers. Defaults to a saved path. */
    saveExportResult?: SaveExportResult;
    /** Seeds `sessionReview.get(sessionId)` per session id. */
    sessionReviews?: Record<string, SessionReview>;
    /** Overrides for the stateful `sessionSpeakers.*` stubs (seeded state lives on the returned `state.sessionSpeakers`). */
    sessionSpeakers?: Partial<DesktopApi["sessionSpeakers"]>;
    /** Overrides for the `diarization.*` stubs; mutable model state lives on the returned `state.diarizationModelState`. */
    diarization?: Partial<DesktopApi["diarization"]>;
    /** Seeds `callRecap.get(sessionId)`'s state per session id. Left out, `not-started`. */
    callRecapStates?: Record<string, CallRecapState>;
    /** Seeds the recap versions on disk per session id. */
    callRecapFiles?: Record<string, CallRecapFile[]>;
    /** What `callRecap.regenerate()` answers. Defaults to `{ started: true }`. */
    callRecapRegenerateStarts?: boolean;
    /** Seeds `railPopover.getState()` — what the popover window draws. Defaults to closed (`null`). */
    railPopoverState?: RailPopoverState | null;
    /** What `railPopover.open()` resolves with. Defaults to `true`; `false` is main refusing a click that only dismissed that menu. */
    railPopoverOpens?: boolean;
    /**
     * What `ask.requestCaptureCutoff()` brokers back. Left out, the fake
     * answers exactly as main's broker does: a real cutoff while a session is
     * seeded, `null` when none is. Set it explicitly to pin either answer —
     * `null` is "no capture owner answered", which is what skips the barrier.
     */
    captureCutoff?: CaptureCutoff | null;
    /** Seeds `models.list()` — one entry per catalog model the test cares about. Defaults to none. */
    /** What `models.download()` resolves with, per model id. Defaults to `{ status: "done" }` for every model. */
    modelDownloadOutcomes?: Record<string, DownloadOutcome>;
    /** Seeds `llmModels.list()` — one entry per `LLM_CATALOG` model the test cares about. Defaults to none. */
    llmModels?: LlmModelSeed[];
    /** Seeds `llmModels.available()` — the real state Home's reasoning-mode option and the language-model section both read. Defaults to `false`, matching a real, freshly-installed build. */
    llmReasoningAvailable?: boolean;
    /** What `llmModels.download()` resolves with, per model id. Defaults to `{ status: "done" }` for every model. */
    llmModelDownloadOutcomes?: Record<string, DownloadOutcome>;
  } = {},
): {
  settings: AppSettings;
  captureVisible: boolean;
  canHideFromCapture: boolean;
  clickThrough: boolean;
  shortcuts: ShortcutSettings;
  shortcutStatus: Record<ShortcutAction, boolean>;
  /** Call counts for the suspend/resume round trip — the recorder must call resume() exactly once per attempt, success or not. */
  suspendCalls: number;
  resumeCalls: number;
  permissionStatus: PermissionStatus;
  /** Call counts per kind — tests pin that "Grant" always does something visible, exactly once per click. */
  requestCalls: Record<string, number>;
  openSettingsCalls: Record<string, number>;
  /** Every profile, keyed by slug — mutate directly to simulate a concurrent external edit (revision-conflict tests). */
  profiles: Record<string, FakeProfileRecord>;
  /** How many times profiles.updateDocument actually landed a write — pins "one document write, not four independent ones" (D30). */
  updateDocumentCalls: number;
  /** The event array `thread.getEvents()`/`onEventAppended` reflect — mutate `threadEvents` directly plus call `emitThreadEvent` to simulate a broadcast from another source. */
  threadEvents: SessionEvent[];
  captureScreenshotCalls: number;
  captureScreenshotForAskCalls: number;
  /** Publishes an event to every `onEventAppended` subscriber, appending it to `threadEvents` too — the fake's stand-in for a main-process broadcast this window didn't itself trigger. */
  emitThreadEvent: (event: SessionEvent) => void;
  /** Publishes "a screenshot was taken" to every `onScreenshotCaptured` subscriber. */
  emitScreenshotCaptured: () => void;
  /** Every request `ask.ask()` received, in order — pins what the renderer actually sent. */
  askCalls: AskRequest[];
  /** Every request `recap.generate()` received, in order — pins what the renderer actually sent. */
  recapCalls: RecapGenerateRequest[];
  /** Every decision `recap.resolvePending()` received, in order. */
  recapResolvePendingCalls: { recapId: string; decision: AskPendingDecision }[];
  /** Every askId `ask.cancel()` received, in order — pins that the composer's Cancel button asked to end the right run. */
  cancelCalls: string[];
  /** Publishes one `ask:chunk`-shaped event to every `ask.onChunk` subscriber, for a given askId — the fake's manual-control counterpart to the auto-delivered `askEvents` default. */
  emitAskChunk: (askId: string, event: AskStreamEvent) => void;
  /** Every cutoff `ask.provideCutoff()` received, in order — pins what the capture owner actually froze. */
  cutoffReplies: AskCutoffReply[];
  /** Publishes an `ask:cutoff-request`-shaped event to every subscriber — the fake's stand-in for main asking the capture owner to freeze a cutoff. */
  emitCutoffRequest: (request: AskCutoffRequest) => void;
  /** Publishes an `askAboutTheCall`-shaped event to every `ask.onAskAboutTheCall` subscriber — the fake's stand-in for the global shortcut firing. No subscriber exists yet; this is here for the task that adds one. */
  emitAskAboutTheCall: () => void;
  /** Publishes the panel-only screen-analysis shortcut event. */
  emitAnalyzeScreen: () => void;
  geminiHasKey: boolean;
  openaiHasKey: boolean;
  anthropicHasKey: boolean;
  /** `null` when no session is active — mutate directly, or use `session.start()`/`session.close()` through the fake API itself. */
  currentSession: CurrentSession | null;
  /** The settings `session.start()` uses whenever its caller omits `settings` — the same defaults a seeded `currentSession` is completed with. */
  defaultSessionSettings: SessionSettings;
  /** Every profile slug `session.start()` was called with, in order. */
  sessionStartCalls: string[];
  /** Every `(profileSlug, settings)` pair `session.start()` was called with, in order — `settings` is `undefined` for a call that omitted it. */
  sessionStarts: Array<{ profileSlug: string; settings?: SessionSettings }>;
  sessionCloseCalls: number;
  /** Every session id `session.continue()` was called with, in order. */
  sessionContinueCalls: string[];
  /** Every session id `session.generateDigest()` was called with, in order. */
  generateDigestCalls: string[];
  /** How many times `session.redigestFailed()` was called. The fake answers with the ids `digestAwaitsRetry` selects from `sessionHistory`, exactly as main does, and runs nothing. */
  redigestFailedCalls: number;
  /** Every `session.resummarize(ids)` call's ids, in order. The fake answers with the ids it was given and runs nothing. */
  resummarizeCalls: string[][];
  sessionHistory: SessionSummary[];
  /** The fake's threads, oldest first. */
  meetings: MeetingDto[];
  /** The fake's scripts; `scripts.list()` answers them most recently used first. */
  scripts: ScriptDto[];
  /** Every `scripts.save()` input, in order. */
  saveScriptCalls: SaveScriptInput[];
  /** Every filename `scripts.markUsed()` received, in order. */
  markScriptUsedCalls: string[];
  /** Every filename `scripts.delete()` deleted, in order. */
  deleteScriptCalls: string[];
  /** Publishes a `scripts:changed`-shaped event. */
  emitScriptsChanged: () => void;
  /** Every `session.assignMeeting()` call, in order. */
  assignMeetingCalls: { sessionIds: string[]; meetingSlug: string | null }[];
  /** Every id list `session.delete()` received, in order. */
  deleteSessionCalls: string[][];
  /** Every name `meetings.create()` received, in order. */
  createMeetingCalls: string[];
  /** The account snapshot `account.get()` answers; the account calls below move it the way the real adapter's states do. */
  account: AccountSnapshot;
  /** Every `account.*` call, in order: `"startSignIn"`, `"useCode"`, `"cancelSignIn"`, `"signOut"`, `"openWeb:<target>"`; `useCode` is recorded as `"useCode:<code>"`. */
  accountCalls: string[];
  /** Publishes an `account:changed`-shaped event and stores the snapshot — drive any account state from a test. */
  emitAccountChanged: (snapshot: AccountSnapshot) => void;
  /** The free-sessions view `freeSessions.get()` answers. */
  freeSessions: FreeSessionsView;
  /** Publishes a `free-sessions:changed`-shaped event and stores the view. */
  emitFreeSessionsChanged: (view: FreeSessionsView) => void;
  /** Every `{ slug, name }` `meetings.rename()` received, in order. */
  renameMeetingCalls: { slug: string; name: string }[];
  /** Every slug `meetings.delete()` received, in order. */
  deleteMeetingCalls: string[];
  /** Publishes a `session:history-changed`-shaped event. */
  emitHistoryChanged: () => void;
  /** Publishes a `meetings:changed`-shaped event. */
  emitMeetingsChanged: () => void;
  /** Publishes a `session:digest-started`-shaped event to every subscriber — the fake's manual-control counterpart to `session.close()`'s auto-delivered default. */
  emitDigestStarted: (sessionId: string) => void;
  /** Publishes a `session:digest-finished`-shaped event to every subscriber. */
  emitDigestFinished: (payload: SessionDigestFinishedPayload) => void;
  /** Publishes a `session:changed`-shaped event to every `session.onChanged` subscriber, and updates `currentSession` too — the fake's manual-control counterpart to `session.start()`/`close()`'s own broadcasts. */
  emitSessionChanged: (session: CurrentSession | null) => void;
  /** Every layout `sessionWindow.setLayout()` received, in order. */
  layouts: SessionWindowLayout[];
  /** Every request `railPopover.open()` received, in order — the trigger rectangle and the menu content the rail sent. */
  railPopoverOpens: RailPopoverOpenRequest[];
  /** Every content `railPopover.update()` received, in order. */
  railPopoverUpdates: RailPopoverContent[];
  /** Every reason `railPopover.close()` was called with, in order (`"request"` when none). */
  railPopoverCloses: string[];
  /** Every height `railPopover.reportHeight()` received, in order. */
  railPopoverHeights: number[];
  /** Every selection `railPopover.select()` received, in order. */
  railPopoverSelections: RailPopoverSelection[];
  /** How many times `railPopover.openSoundSettings()` was called. */
  soundSettingsCalls: number;
  /** Publishes a `rail-popover:state`-shaped event to the popover's subscribers, and stores the state too. */
  emitRailPopoverState: (next: RailPopoverState | null) => void;
  /** Publishes a `rail-popover:selected`-shaped event — main relaying a row chosen in the popover to the rail. */
  emitRailPopoverSelected: (selection: RailPopoverSelection) => void;
  /** Publishes a `rail-popover:closed`-shaped event — main telling the rail the popover is gone. */
  emitRailPopoverClosed: (reason: RailPopoverCloseReason) => void;
  /** Every session's checklist, by session id. A session with no entry is seeded from its profile on first `checklist.get()`. */
  checklists: Record<string, ChecklistItem[]>;
  /** Publishes a `checklist:changed`-shaped event to every `checklist.onChanged` subscriber, and stores the list too. */
  emitChecklistChanged: (snapshot: SessionChecklistSnapshot) => void;
  /** How many times `panel.collapse()` was called — the panel window asking main to take it off screen. */
  panelCollapseCalls: number;
  /** Whether `panel.isVisible()` currently answers true. */
  panelVisible: boolean;
  /** Publishes a `panel:visibility-changed`-shaped event to every subscriber, and updates `panelVisible` too — the fake's stand-in for the panel window's own `show`/`hide`. */
  emitPanelVisibility: (visible: boolean) => void;
  /** The edge `sessionWindow.getSide()` answers with. */
  railSide: RailSide;
  /** Publishes a `session-window:side-changed`-shaped event and updates `railSide`. */
  emitRailSide: (side: RailSide) => void;
  /** Whether `panel.getMoved()` answers true. */
  panelMoved: boolean;
  /** Publishes a `panel:moved-changed`-shaped event and updates `panelMoved`. */
  emitPanelMoved: (moved: boolean) => void;
  /** How many times `panel.returnToRail()` was called. */
  returnToRailCalls: number;
  /** The tab `panel.getTab()` answers with. */
  panelTab: PanelTab;
  /** Publishes a `panel:tab-changed`-shaped event and updates `panelTab` — what main does after the panel reports one. */
  emitPanelTab: (tab: PanelTab) => void;
  /** Publishes a `panel:select-tab`-shaped event — main telling the panel window to select a tab. */
  emitSelectTab: (tab: PanelTab) => void;
  /** Every tab `panel.showTab()` was asked for, in order — the rail's Checklist row. */
  showTabCalls: PanelTab[];
  /** Every tab `panel.reportTab()` received, in order — the panel telling main what it shows. */
  reportedTabs: PanelTab[];
  /** How many times `ask.runAboutTheCall()` was called — the rail's Ask button. */
  askRunAboutTheCallCalls: number;
  /** How many times `app.showBase()` was called. */
  showBaseCalls: number;
  /** What `updates.getStatus()` reflects; `emitUpdateStatus` changes it like main's broadcast. */
  updateStatus: UpdateStatus;
  /** How many times `updates.check()` / `updates.install()` was called. */
  updateCheckCalls: number;
  updateInstallCalls: number;
  emitUpdateStatus: (status: UpdateStatus) => void;
  /** Every mode `mainWindow.setMode()` received, in order. */
  mainWindowModes: MainWindowMode[];
  /** Every segment `transcription.submitSegment()` received, in order — pins what the renderer actually submitted. */
  submittedSegments: SubmittedSegment[];
  /** Every reply `transcription.flushComplete()` received, in order. */
  flushCompletes: FlushComplete[];
  /** Every report `transcription.reportCaptureState()` received, in order. */
  captureStateReports: CaptureStateReport[];
  /** Every `transcription.submitPreview()` argument, in order. */
  captionPreviews: CaptionPreview[];
  /** Publishes a `transcription:live-caption`-shaped event to every subscriber. */
  emitLiveCaption: (update: LiveCaptionUpdate) => void;
  /** How many times `transcription.retry()` was called. */
  transcriptionRetryCalls: number;
  /** Every `ask.resolvePending()` call, in order — pins the renderer's "recent speech still processing" decision. */
  resolvePendingCalls: { askId: string; decision: AskPendingDecision }[];
  /** The engine state `transcription.getState()`/`onStateChanged` reflect — mutate directly, or call `emitTranscriptionState` to simulate a broadcast. */
  transcriptionState: TranscriptionEngineState;
  /** Publishes a `transcription:state-changed`-shaped event to every subscriber, and updates `transcriptionState` too. */
  emitTranscriptionState: (state: TranscriptionEngineState) => void;
  /** Publishes a `transcription:flush-request`-shaped event to every subscriber — the fake's stand-in for main asking the capture owner to flush open audio through a cutoff. */
  emitFlushRequest: (request: FlushRequest) => void;
  /** Simulates main's `transcription:power-event` broadcast (sleep and wake). */
  emitPowerEvent: (event: PowerEvent) => void;
  /** Every model id `models.download()` was called with, in order. */

  /** Every model id `models.cancel()` was called with, in order. */

  /** Every model id `models.remove()` was called with, in order. */

  /** What `llmModels.list()` currently reflects — mutate directly, or drive it through `llmModels.download()`/`cancel()`/`emitLlmModelProgress` like the real subsystem would. */
  llmModels: LlmModelState[];
  /** Every model id `llmModels.download()` was called with, in order. */
  llmModelDownloadCalls: string[];
  /** Every model id `llmModels.cancel()` was called with, in order. */
  llmModelCancelCalls: string[];
  /** Publishes a `llm-models:progress-changed`-shaped event to every subscriber, and updates the matching entry in `llmModels` too — the fake's stand-in for main's own download broadcasts. */
  emitLlmModelProgress: (progress: DownloadProgress) => void;
  /** What `transcription.engines()` currently reflects — driven by `downloadModel()` like the real subsystem. */
  transcriptionEngines: TranscriptionEngineOption[];
  /** Every model id `transcription.downloadModel()` was called with, in order. */
  transcriptionModelDownloadCalls: string[];
  /** Every model id `transcription.cancelModelDownload()` was called with, in order. */
  transcriptionModelCancelCalls: string[];
  /** Publishes a `transcription:model-progress-changed`-shaped event to every subscriber. */
  emitTranscriptionModelProgress: (progress: DownloadProgress) => void;
  /** Every record `log.record()` was called with, in order — the renderer log bridge's own call log. */
  logRecords: {
    level: LogLevel;
    event: string;
    fields?: LogFields;
    err?: LogRecord["err"];
  }[];
  /** Call audio manifests by session id; `callAudio.delete` turns one into `deleted`. */
  callAudioManifests: Record<string, CallAudioManifest>;
  /** Every session id `callAudio.delete()` received, in order. */
  callAudioDeleteCalls: string[];
  /** Every `callAudio.saveExport()` input, in order. */
  saveExportCalls: SaveExportInput[];
  /** Every `callAudio.read()` input, in order. */
  callAudioReadCalls: { sessionId: string; file: string; offset: number; length: number }[];
  /** Reviews by session id; `sessionReview.patch` applies to them like main does. */
  sessionReviews: Record<string, SessionReview>;
  /** Every `sessionReview.patch()` input, in order. */
  sessionReviewPatches: SessionReviewPatch[];
  /** Speaker sidecars by session id; `sessionSpeakers.patch` applies patches like main does. */
  sessionSpeakers: Record<string, SessionSpeakers>;
  /** Every `sessionSpeakers.patch()` input, in order. */
  sessionSpeakerPatches: SessionSpeakersPatch[];
  /** Every `sessionSpeakers.suggestions()` request, in order. */
  sessionSpeakerSuggestionsCalls: SpeakerSuggestionsRequest[];
  /** Publishes a `session:speakers-changed` event. */
  emitSessionSpeakersChanged: (sessionId: string) => void;
  /** The diarization model bundle's fake on-disk state. */
  diarizationModelState: DiarizationModelState;
  /** How many times `diarization.downloadModel()` / `cancelModelDownload()` were called. */
  diarizationModelDownloadCalls: number;
  diarizationModelCancelCalls: number;
  /** Every `diarization.redetect()` request, in order. */
  diarizationRedetects: DiarizationRedetectRequest[];
  /** Publishes a `diarization:model-progress-changed` event and stores the progress. */
  emitDiarizationModelProgress: (progress: DownloadProgress) => void;
  /** Recap states by session id; `regenerate` turns one `generating`. */
  callRecapStates: Record<string, CallRecapState>;
  /** Recap versions on disk by session id. */
  callRecapFiles: Record<string, CallRecapFile[]>;
  /** Every `callRecap.get()` call, in order. */
  callRecapGetCalls: { sessionId: string; version?: number }[];
  /** Every session id `callRecap.regenerate()` received, in order. */
  callRecapRegenerateCalls: string[];
  /** Every `callRecap.ensure()` argument, in order. */
  callRecapEnsureCalls: (string[] | undefined)[];
  /** Publishes a `call-recap:started` event. */
  emitCallRecapStarted: (sessionId: string) => void;
  /** Publishes a `call-recap:finished` event. */
  emitCallRecapFinished: (payload: CallRecapFinishedPayload) => void;
  /** The Cloud Sync status `sync.getStatus()` answers. */
  syncStatus: SyncStatusDto;
  /** Every `sync.*` call, in order. */
  syncCalls: string[];
  /** Publishes a `sync:changed` event after merging into `syncStatus`. */
  emitSyncChanged: (next: Partial<SyncStatusDto>) => void;
} {
  const state = {
    callAudioManifests: { ...initial.callAudioManifests } as Record<string, CallAudioManifest>,
    callAudioDeleteCalls: [] as string[],
    saveExportCalls: [] as SaveExportInput[],
    callAudioReadCalls: [] as { sessionId: string; file: string; offset: number; length: number }[],
    sessionReviews: { ...initial.sessionReviews } as Record<string, SessionReview>,
    sessionReviewPatches: [] as SessionReviewPatch[],
    sessionSpeakers: {} as Record<string, SessionSpeakers>,
    sessionSpeakerPatches: [] as SessionSpeakersPatch[],
    sessionSpeakerSuggestionsCalls: [] as SpeakerSuggestionsRequest[],
    emitSessionSpeakersChanged: (sessionId: string): void => {
      for (const listener of sessionSpeakersChangedListeners) listener(sessionId);
    },
    diarizationModelState: {
      installed: false,
      binaryReady: true,
      progress: null,
    } as DiarizationModelState,
    diarizationModelDownloadCalls: 0,
    diarizationModelCancelCalls: 0,
    diarizationRedetects: [] as DiarizationRedetectRequest[],
    emitDiarizationModelProgress: (progress: DownloadProgress): void => {
      state.diarizationModelState = { ...state.diarizationModelState, progress };
      for (const listener of diarizationModelProgressListeners) listener(progress);
    },
    callRecapStates: { ...initial.callRecapStates } as Record<string, CallRecapState>,
    callRecapFiles: { ...initial.callRecapFiles } as Record<string, CallRecapFile[]>,
    callRecapGetCalls: [] as { sessionId: string; version?: number }[],
    callRecapRegenerateCalls: [] as string[],
    callRecapEnsureCalls: [] as (string[] | undefined)[],
    emitCallRecapStarted: (sessionId: string): void => {
      for (const listener of callRecapStartedListeners) listener(sessionId);
    },
    emitCallRecapFinished: (payload: CallRecapFinishedPayload): void => {
      for (const listener of callRecapFinishedListeners) listener(payload);
    },
    settings: {
      locale: "en",
      theme: "system",
      shortcuts: DEFAULT_SHORTCUTS,
      audioMode: "both",
      captureDisplayId: null,
      hasCompletedOnboarding: true,
      setupVersion: 1,
      transcriptionMode: "local-parakeet",
      answers: {
        version: 1,
        tier: "BYOK",
        vendor: "GEMINI",
        modelId: "gemini-3.8-flash",
        localModelId: DEFAULT_LLM_MODEL_ID,
      },
      microphoneDeviceId: null,
      saveCallAudio: false,
      liveCaptions: false,
      speakerDiarizationEnabled: true,
      callAudioConsentAcknowledged: false,
      callAudioRetentionDays: 30,
      // A settled person: the call-audio question was already put to them and the
      // rail's first-save note already dismissed, so neither one-time surface
      // covers a test about something else. Tests of those surfaces set `false`.
      callAudioPromptSeen: true,
      callAudioFirstStartNoteSeen: true,
      ...initial.settings,
    } as AppSettings,
    captureVisible: initial.captureVisible ?? false,
    canHideFromCapture: initial.canHideFromCapture ?? true,
    clickThrough: initial.clickThrough ?? false,
    shortcuts: { ...DEFAULT_SHORTCUTS, ...initial.shortcuts },
    shortcutStatus: { ...DEFAULT_STATUS, ...initial.shortcutStatus },
    suspendCalls: 0,
    resumeCalls: 0,
    permissionStatus: {
      ...DEFAULT_PERMISSION_STATUS,
      ...initial.permissionStatus,
    },
    requestCalls: { microphone: 0, screen: 0 } as Record<string, number>,
    openSettingsCalls: { microphone: 0, screen: 0 } as Record<string, number>,
    profiles: {} as Record<string, FakeProfileRecord>,
    checklists: (initial.checklistItems && initial.currentSession
      ? { [initial.currentSession.sessionId]: [...initial.checklistItems] }
      : {}) as Record<string, ChecklistItem[]>,
    emitChecklistChanged: (snapshot: SessionChecklistSnapshot) => {
      state.checklists[snapshot.sessionId] = snapshot.items;
      for (const listener of checklistListeners) listener(snapshot);
    },
    updateDocumentCalls: 0,
    threadEvents: [...(initial.threadEvents ?? [])] as SessionEvent[],
    captureScreenshotCalls: 0,
    captureScreenshotForAskCalls: 0,
    askCalls: [] as AskRequest[],
    recapCalls: [] as RecapGenerateRequest[],
    recapResolvePendingCalls: [] as {
      recapId: string;
      decision: AskPendingDecision;
    }[],
    cancelCalls: [] as string[],
    cutoffReplies: [] as AskCutoffReply[],
    geminiHasKey: initial.geminiHasKey ?? false,
    openaiHasKey: initial.openaiHasKey ?? false,
    anthropicHasKey: initial.anthropicHasKey ?? false,
    defaultSessionSettings: DEFAULT_SESSION_SETTINGS,
    currentSession: initial.currentSession
      ? ({
          startedAt: DEFAULT_SESSION_STARTED_AT,
          settings: DEFAULT_SESSION_SETTINGS,
          ...initial.currentSession,
        } satisfies CurrentSession)
      : null,
    sessionStartCalls: [] as string[],
    sessionStarts: [] as Array<{
      profileSlug: string;
      settings?: SessionSettings;
    }>,
    sessionCloseCalls: 0,
    sessionContinueCalls: [] as string[],
    layouts: [] as SessionWindowLayout[],
    panelCollapseCalls: 0,
    panelVisible: initial.panelVisible ?? false,
    railSide: initial.railSide ?? ("right" as RailSide),
    panelMoved: initial.panelMoved ?? false,
    returnToRailCalls: 0,
    railPopoverOpens: [] as RailPopoverOpenRequest[],
    railPopoverUpdates: [] as RailPopoverContent[],
    railPopoverCloses: [] as string[],
    railPopoverHeights: [] as number[],
    railPopoverSelections: [] as RailPopoverSelection[],
    soundSettingsCalls: 0,
    railPopoverState: initial.railPopoverState ?? (null as RailPopoverState | null),
    panelTab: initial.panelTab ?? ("thread" as PanelTab),
    showTabCalls: [] as PanelTab[],
    reportedTabs: [] as PanelTab[],
    askRunAboutTheCallCalls: 0,
    showBaseCalls: 0,
    updateStatus: initial.updateStatus ?? ({ state: "idle" } as UpdateStatus),
    updateCheckCalls: 0,
    updateInstallCalls: 0,
    mainWindowModes: [] as MainWindowMode[],
    generateDigestCalls: [] as string[],
    redigestFailedCalls: 0,
    resummarizeCalls: [] as string[][],
    sessionHistory: [...(initial.sessionHistory ?? [])] as SessionSummary[],
    meetings: [...(initial.meetings ?? [])] as MeetingDto[],
    scripts: [...(initial.scripts ?? [])] as ScriptDto[],
    saveScriptCalls: [] as SaveScriptInput[],
    markScriptUsedCalls: [] as string[],
    deleteScriptCalls: [] as string[],
    assignMeetingCalls: [] as {
      sessionIds: string[];
      meetingSlug: string | null;
    }[],
    deleteSessionCalls: [] as string[][],
    createMeetingCalls: [] as string[],
    account: initial.account ?? SIGNED_OUT_ACCOUNT,
    accountCalls: [] as string[],
    freeSessions: initial.freeSessions ?? DEFAULT_FREE_SESSIONS,
    emitFreeSessionsChanged: (view: FreeSessionsView): void => {
      state.freeSessions = view;
      for (const listener of freeSessionsListeners) listener(view);
    },
    syncStatus: {
      available: false,
      enabled: false,
      bound: false,
      syncing: false,
      lastSyncedAt: null,
      lastError: null,
      cursor: 0,
      conflicts: [],
      excludedProfiles: [],
      ...initial.syncStatus,
    } as SyncStatusDto,
    syncCalls: [] as string[],
    renameMeetingCalls: [] as { slug: string; name: string }[],
    deleteMeetingCalls: [] as string[],
    submittedSegments: [] as SubmittedSegment[],
    flushCompletes: [] as FlushComplete[],
    captureStateReports: [] as CaptureStateReport[],
    captionPreviews: [] as CaptionPreview[],
    transcriptionRetryCalls: 0,
    resolvePendingCalls: [] as {
      askId: string;
      decision: AskPendingDecision;
    }[],
    transcriptionState: {
      status: "stopped",
      engineRunId: null,
      modelId: "large-v3-turbo",
      detail: null,
      queueDepth: 0,
      inFlight: false,
      speakingChannels: [],
      droppedCount: 0,
      health: healthForStatus(initial.transcriptionState?.status ?? "stopped"),
      ...initial.transcriptionState,
    } as TranscriptionEngineState,
    llmModels: (initial.llmModels ?? []).map(completeLlmModelSeed),
    llmModelDownloadCalls: [] as string[],
    llmModelCancelCalls: [] as string[],
    transcriptionEngines: (
      initial.transcriptionEngines ?? [{ mode: "local-parakeet", installed: true }]
    ).map(completeTranscriptionEngineSeed),
    transcriptionModelDownloadCalls: [] as string[],
    transcriptionModelCancelCalls: [] as string[],
    /** Every record `log.record()` was called with, in order — pins what a component actually forwarded. */
    logRecords: [] as {
      level: LogLevel;
      event: string;
      fields?: LogFields;
      err?: LogRecord["err"];
    }[],
    // Referencing `threadEventListeners`/`threadNavigateListeners`/`askChunkListeners`/
    // `digestStartedListeners`/`digestFinishedListeners`/`transcriptionStateListeners`/
    // `flushRequestListeners` (declared further down, alongside every other
    // `*Listeners` set) is safe here: these functions are only ever *called*
    // later, well after those declarations have run — a standard
    // self-referential-closure pattern, not a real temporal-dead-zone hazard.
    emitThreadEvent: (event: SessionEvent): void => {
      state.threadEvents = [...state.threadEvents, event];
      for (const listener of threadEventListeners) listener(event);
    },
    emitScreenshotCaptured: (): void => {
      for (const listener of screenshotCapturedListeners) listener();
    },
    emitAskChunk: (askId: string, event: AskStreamEvent): void => {
      for (const listener of askChunkListeners) listener({ askId, event });
    },
    emitCutoffRequest: (request: AskCutoffRequest): void => {
      for (const listener of cutoffRequestListeners) listener(request);
    },
    emitAskAboutTheCall: (): void => {
      for (const listener of askAboutTheCallListeners) listener();
    },
    emitAnalyzeScreen: (): void => {
      for (const listener of analyzeScreenListeners) listener();
    },
    emitDigestStarted: (sessionId: string): void => {
      for (const listener of digestStartedListeners) listener(sessionId);
    },
    emitDigestFinished: (payload: SessionDigestFinishedPayload): void => {
      for (const listener of digestFinishedListeners) listener(payload);
    },
    emitHistoryChanged: (): void => {
      for (const listener of historyChangedListeners) listener();
    },
    emitAccountChanged: (snapshot: AccountSnapshot): void => {
      state.account = snapshot;
      for (const listener of accountChangedListeners) listener(snapshot);
    },
    emitSyncChanged: (next: Partial<SyncStatusDto>): void => {
      state.syncStatus = { ...state.syncStatus, ...next };
      for (const listener of syncChangedListeners) listener(state.syncStatus);
    },
    emitMeetingsChanged: (): void => {
      for (const listener of meetingsChangedListeners) listener();
    },
    emitScriptsChanged: (): void => {
      for (const listener of scriptsChangedListeners) listener();
    },
    emitSessionChanged: (session: CurrentSession | null): void => {
      state.currentSession = session;
      for (const listener of sessionChangedListeners) listener(session);
    },
    emitPanelVisibility: (visible: boolean): void => {
      state.panelVisible = visible;
      for (const listener of panelVisibilityListeners) listener(visible);
    },
    emitRailSide: (side: RailSide): void => {
      state.railSide = side;
      for (const listener of railSideListeners) listener(side);
    },
    emitPanelMoved: (moved: boolean): void => {
      state.panelMoved = moved;
      for (const listener of panelMovedListeners) listener(moved);
    },
    emitPanelTab: (tab: PanelTab): void => {
      state.panelTab = tab;
      for (const listener of panelTabListeners) listener(tab);
    },
    emitRailPopoverState: (next: RailPopoverState | null): void => {
      state.railPopoverState = next;
      for (const listener of railPopoverStateListeners) listener(next);
    },
    emitRailPopoverSelected: (selection: RailPopoverSelection): void => {
      for (const listener of railPopoverSelectedListeners) listener(selection);
    },
    emitRailPopoverClosed: (reason: RailPopoverCloseReason): void => {
      for (const listener of railPopoverClosedListeners) listener(reason);
    },
    emitSelectTab: (tab: PanelTab): void => {
      for (const listener of selectTabListeners) listener(tab);
    },
    emitTranscriptionState: (nextState: TranscriptionEngineState): void => {
      state.transcriptionState = nextState;
      for (const listener of transcriptionStateListeners) listener(nextState);
    },
    emitLiveCaption: (update: LiveCaptionUpdate): void => {
      for (const listener of liveCaptionListeners) listener(update);
    },
    emitPowerEvent: (event: PowerEvent): void => {
      for (const listener of powerEventListeners) listener(event);
    },
    emitFlushRequest: (request: FlushRequest): void => {
      for (const listener of flushRequestListeners) listener(request);
    },
    emitUpdateStatus: (status: UpdateStatus): void => {
      state.updateStatus = status;
      for (const listener of updateStatusListeners) listener(status);
    },
    emitLlmModelProgress: (progress: DownloadProgress): void => {
      state.llmModels = state.llmModels.map((model) =>
        model.entry.id === progress.modelId ? { ...model, progress } : model,
      );
      for (const listener of llmModelsProgressListeners) listener(progress);
    },
    emitTranscriptionModelProgress: (progress: DownloadProgress): void => {
      state.transcriptionEngines = state.transcriptionEngines.map((engine) =>
        engine.model.id === progress.modelId
          ? { ...engine, model: { ...engine.model, progress } }
          : engine,
      );
      for (const listener of transcriptionModelProgressListeners) listener(progress);
    },
  };

  let revisionCounter = 0;
  const nextRevision = (): string => {
    revisionCounter += 1;
    return `fake-rev-${revisionCounter}`;
  };

  for (const seed of initial.profiles ?? []) {
    const slug = deriveProfileSlug(seed.name);
    state.profiles[slug] = {
      document: {
        slug,
        name: seed.name,
        confidential: seed.confidential ?? false,
        model: seed.model,
        icon: seed.icon,
        audioSaving: seed.audioSaving,
        instructions: seed.instructions ?? "",
        unknownFrontmatterLines: [],
        revision: nextRevision(),
      },
      notes: (seed.notes ?? []).map((note) => ({
        ...note,
        revision: nextRevision(),
      })),
      checklistText: seed.checklistText ?? "",
      checklistRevision: seed.checklistText !== undefined ? nextRevision() : null,
    };
  }
  const listeners = new Set<(settings: AppSettings) => void>();
  const captureVisibilityListeners = new Set<(status: CaptureVisibilityStatus) => void>();
  // Mirrors main's `resolveCaptureVisibilityStatus`: a build that cannot hide always reads visible.
  const captureVisibility = (): CaptureVisibilityStatus => ({
    visible: state.captureVisible || !state.canHideFromCapture,
    canHide: state.canHideFromCapture,
  });
  const clickThroughListeners = new Set<(enabled: boolean) => void>();
  const shortcutsListeners = new Set<(shortcuts: ShortcutSettings) => void>();
  const threadEventListeners = new Set<(event: SessionEvent) => void>();
  const screenshotCapturedListeners = new Set<() => void>();
  const askChunkListeners = new Set<(payload: { askId: string; event: AskStreamEvent }) => void>();
  const recapEventListeners = new Set<
    (payload: { recapId: string; event: RecapStreamEvent }) => void
  >();
  const cutoffRequestListeners = new Set<(request: AskCutoffRequest) => void>();
  const askAboutTheCallListeners = new Set<() => void>();
  const analyzeScreenListeners = new Set<() => void>();
  const digestStartedListeners = new Set<(sessionId: string) => void>();
  const digestFinishedListeners = new Set<(payload: SessionDigestFinishedPayload) => void>();
  const historyChangedListeners = new Set<() => void>();
  const callAudioChangedListeners = new Set<(sessionId: string) => void>();
  const callRecapStartedListeners = new Set<(sessionId: string) => void>();
  const callRecapFinishedListeners = new Set<(payload: CallRecapFinishedPayload) => void>();
  const sessionSpeakersChangedListeners = new Set<(sessionId: string) => void>();
  const diarizationModelProgressListeners = new Set<(progress: DownloadProgress) => void>();
  const meetingsChangedListeners = new Set<() => void>();
  const scriptsChangedListeners = new Set<() => void>();
  // A clock past every seeded script, so "used now" always sorts first.
  let scriptClock = Math.max(0, ...(initial.scripts ?? []).map((script) => script.lastUsedAt));
  const nextScriptTime = (): number => (scriptClock += 1);
  /** The same rule as main: `<title>.md`, else `<title> (2).md`…, compared without case. */
  const freeScriptFilename = (title: string, except?: string): string => {
    const taken = new Set(
      state.scripts
        .filter((script) => script.filename !== except)
        .map((script) => script.filename.toLowerCase()),
    );
    for (let n = 1; ; n += 1) {
      const candidate = n === 1 ? `${title}.md` : `${title} (${n}).md`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  };
  const accountChangedListeners = new Set<(snapshot: AccountSnapshot) => void>();
  const freeSessionsListeners = new Set<(view: FreeSessionsView) => void>();
  const syncChangedListeners = new Set<(status: SyncStatusDto) => void>();
  const sessionChangedListeners = new Set<(session: CurrentSession | null) => void>();
  const transcriptionStateListeners = new Set<(state: TranscriptionEngineState) => void>();
  const flushRequestListeners = new Set<(request: FlushRequest) => void>();
  const powerEventListeners = new Set<(event: PowerEvent) => void>();
  const liveCaptionListeners = new Set<(update: LiveCaptionUpdate) => void>();
  const panelVisibilityListeners = new Set<(visible: boolean) => void>();
  const railSideListeners = new Set<(side: RailSide) => void>();
  const panelMovedListeners = new Set<(moved: boolean) => void>();
  const panelTabListeners = new Set<(tab: PanelTab) => void>();
  const railPopoverStateListeners = new Set<(state: RailPopoverState | null) => void>();
  const railPopoverSelectedListeners = new Set<(selection: RailPopoverSelection) => void>();
  const railPopoverClosedListeners = new Set<(reason: RailPopoverCloseReason) => void>();
  const selectTabListeners = new Set<(tab: PanelTab) => void>();
  const checklistListeners = new Set<(snapshot: SessionChecklistSnapshot) => void>();
  const llmModelsProgressListeners = new Set<(progress: DownloadProgress) => void>();
  const updateStatusListeners = new Set<(status: UpdateStatus) => void>();
  const transcriptionModelProgressListeners = new Set<(progress: DownloadProgress) => void>();

  const api: DesktopApi = {
    app: {
      getVersion: async () => initial.version ?? "0.1.0",
      showBase: async () => {
        state.showBaseCalls += 1;
      },
      getPlatform: async () => initial.platform ?? "mac",
    },
    notices: {
      get: async () =>
        initial.noticesText === undefined
          ? "# Third-party notices\nSample text"
          : initial.noticesText,
    },
    updates: {
      getStatus: async () => state.updateStatus,
      check: async () => {
        state.updateCheckCalls += 1;
        return state.updateStatus;
      },
      // Mirrors main: refused while a session runs or when nothing is ready.
      install: async () => {
        state.updateInstallCalls += 1;
        return state.updateStatus.state === "ready" && state.currentSession === null;
      },
      onStatus: (listener) => {
        updateStatusListeners.add(listener);
        return () => updateStatusListeners.delete(listener);
      },
    },
    mainWindow: {
      setMode: async (mode) => {
        state.mainWindowModes.push(mode);
      },
    },
    settings: {
      get: async () => state.settings,
      update: async (patch: Partial<AppSettings>) => {
        // Restrict the patch to the same field allow-list the real
        // `settings:update` handler enforces (`SETTINGS_PATCH_FIELDS`,
        // `@shared/types`), instead of merging it blindly. A blind merge
        // here previously accepted a field the real handler silently
        // dropped — see task-5-review.md C1/C2.
        state.settings = {
          ...state.settings,
          ...pickAllowedSettingsFields(patch),
        };
        for (const listener of listeners) listener(state.settings);
        return state.settings;
      },
      onChanged: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    overlay: {
      getCaptureVisibility: async () => captureVisibility(),
      setCaptureVisible: async (visible: boolean) => {
        state.captureVisible = visible;
        const status = captureVisibility();
        for (const listener of captureVisibilityListeners) listener(status);
        return status;
      },
      onCaptureVisibilityChanged: (listener) => {
        captureVisibilityListeners.add(listener);
        return () => captureVisibilityListeners.delete(listener);
      },
      getClickThrough: async () => state.clickThrough,
      setClickThrough: async (enabled: boolean) => {
        state.clickThrough = enabled;
        for (const listener of clickThroughListeners) listener(state.clickThrough);
        return state.clickThrough;
      },
      onClickThroughChanged: (listener) => {
        clickThroughListeners.add(listener);
        return () => clickThroughListeners.delete(listener);
      },
    },
    shortcuts: {
      get: async () => state.shortcuts,
      update: async (action: ShortcutAction, accelerator: string) => {
        state.shortcuts = { ...state.shortcuts, [action]: accelerator };
        state.shortcutStatus = { ...state.shortcutStatus, [action]: true };
        for (const listener of shortcutsListeners) listener(state.shortcuts);
        return state.shortcuts;
      },
      getStatus: async () => state.shortcutStatus,
      suspend: async () => {
        state.suspendCalls += 1;
      },
      resume: async () => {
        state.resumeCalls += 1;
      },
      onChanged: (listener) => {
        shortcutsListeners.add(listener);
        return () => shortcutsListeners.delete(listener);
      },
    },
    permissions: {
      check: async () => state.permissionStatus,
      // A real request may or may not change anything — the fake never
      // silently grants on the caller's behalf. Tests that want to exercise
      // "the user granted it" set `initial.permissionStatus` (or mutate
      // `state.permissionStatus` between calls) themselves, and this always
      // returns whatever is current, exactly like the real IPC contract's
      // "always the re-read state" guarantee.
      request: async (kind) => {
        state.requestCalls[kind] = (state.requestCalls[kind] ?? 0) + 1;
        return state.permissionStatus;
      },
      openSystemSettings: async (kind) => {
        state.openSettingsCalls[kind] = (state.openSettingsCalls[kind] ?? 0) + 1;
      },
    },
    capture: {
      listDisplays: async () => initial.displays ?? DEFAULT_DISPLAYS,
      getScreenSource: async () =>
        initial.screenSource === undefined
          ? { id: "screen:0:0", name: "Screen 1", displayId: "1" }
          : initial.screenSource,
      getSystemAudioStrategy: async () => initial.systemAudioStrategy ?? "desktop-capturer-legacy",
      setSessionDisplay: async () => {},
    },
    profiles: {
      list: async (): Promise<ProfileSummaryDto[]> =>
        Object.values(state.profiles)
          .map((record) => ({
            slug: record.document.slug,
            name: record.document.name,
            confidential: record.document.confidential,
            model: record.document.model,
            icon: record.document.icon,
            noteCount: record.notes.length,
            audioSaving: record.document.audioSaving,
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),

      get: async (slug: string): Promise<ProfileEditorSnapshotDto | null> => {
        const record = state.profiles[slug];
        if (!record) return null;
        return {
          document: record.document,
          notes: record.notes,
          checklist: {
            text: record.checklistText,
            revision: record.checklistRevision,
          },
        };
      },

      create: async (
        input: CreateProfileInput,
      ): Promise<ProfileOperationResult<ProfileDocumentDto>> => {
        if (initial.profilesLocked) return lockedResult();
        const slug = deriveProfileSlug(input.name);
        if (state.profiles[slug]) {
          return {
            ok: false,
            error: { kind: "collision", message: `"${slug}" already exists` },
          };
        }
        const document: ProfileDocumentDto = {
          slug,
          name: input.name,
          confidential: input.confidential ?? false,
          model: input.model,
          icon: input.icon,
          instructions: input.instructions ?? "",
          unknownFrontmatterLines: [],
          revision: nextRevision(),
        };
        state.profiles[slug] = {
          document,
          notes: [],
          checklistText: "",
          checklistRevision: nextRevision(),
        };
        return { ok: true, value: document };
      },

      updateDocument: async (
        input: UpdateProfileDocumentInput,
      ): Promise<ProfileOperationResult<ProfileDocumentDto>> => {
        if (initial.profilesLocked) return lockedResult();
        const record = state.profiles[input.slug];
        if (!record)
          return {
            ok: false,
            error: { kind: "not-found", message: "no such profile" },
          };
        if (record.document.revision !== input.expectedRevision) {
          return {
            ok: false,
            error: {
              kind: "revision-conflict",
              message: "changed outside the app",
            },
            current: record.document,
          };
        }
        state.updateDocumentCalls += 1;
        record.document = {
          slug: input.slug,
          name: input.name,
          confidential: input.confidential,
          model: input.model,
          icon: input.icon,
          audioSaving: input.audioSaving,
          instructions: input.instructions,
          unknownFrontmatterLines: input.unknownFrontmatterLines,
          revision: nextRevision(),
        };
        return { ok: true, value: record.document };
      },

      updateChecklist: async (input: UpdateProfileChecklistInput) => {
        if (initial.profilesLocked) return lockedResult();
        const record = state.profiles[input.slug];
        if (!record)
          return {
            ok: false,
            error: { kind: "not-found" as const, message: "no such profile" },
          };
        if (record.checklistRevision !== input.expectedRevision) {
          return {
            ok: false,
            error: {
              kind: "revision-conflict" as const,
              message: "changed outside the app",
            },
            current: {
              text: record.checklistText,
              revision: record.checklistRevision,
            },
          };
        }
        record.checklistText = input.text;
        record.checklistRevision = nextRevision();
        return {
          ok: true,
          value: {
            text: record.checklistText,
            revision: record.checklistRevision,
          },
        };
      },

      updateNote: async (
        input: UpdateProfileNoteInput,
      ): Promise<ProfileOperationResult<ProfileNoteDto>> => {
        if (initial.profilesLocked) return lockedResult();
        const record = state.profiles[input.slug];
        if (!record)
          return {
            ok: false,
            error: { kind: "not-found", message: "no such profile" },
          };
        const existing = record.notes.find((note) => note.filename === input.filename);
        if ((existing?.revision ?? null) !== input.expectedRevision) {
          return {
            ok: false,
            error: {
              kind: "revision-conflict",
              message: "changed outside the app",
            },
            current: existing,
          };
        }
        const updated: ProfileNoteDto = {
          filename: input.filename,
          content: input.content,
          revision: nextRevision(),
        };
        record.notes = [
          ...record.notes.filter((note) => note.filename !== input.filename),
          updated,
        ];
        return { ok: true, value: updated };
      },

      deleteNote: async (
        input: DeleteProfileNoteInput,
      ): Promise<ProfileOperationResult<undefined>> => {
        if (initial.profilesLocked) return lockedResult();
        if (!input.confirmed) {
          return {
            ok: false,
            error: { kind: "invalid", message: "confirmation required" },
          };
        }
        const record = state.profiles[input.slug];
        if (!record)
          return {
            ok: false,
            error: { kind: "not-found", message: "no such profile" },
          };
        record.notes = record.notes.filter((note) => note.filename !== input.filename);
        return { ok: true, value: undefined };
      },

      delete: async (input: DeleteProfileInput): Promise<ProfileOperationResult<undefined>> => {
        if (initial.profilesLocked) return lockedResult();
        if (!input.confirmed) {
          return {
            ok: false,
            error: { kind: "invalid", message: "confirmation required" },
          };
        }
        if (!state.profiles[input.slug]) {
          return {
            ok: false,
            error: { kind: "not-found", message: "no such profile" },
          };
        }
        delete state.profiles[input.slug];
        return { ok: true, value: undefined };
      },

      isLocked: async () => initial.profilesLocked ?? false,
    },
    thread: {
      getEvents: async () => state.threadEvents,
      captureScreenshot: async (): Promise<SessionEvent | null> => {
        state.captureScreenshotCalls += 1;
        const event =
          initial.threadCaptureResult === undefined
            ? ({
                t: 1_000 + state.captureScreenshotCalls,
                kind: "screen",
                imageRef: `screenshots/fake-${state.captureScreenshotCalls}.png`,
              } satisfies SessionEvent)
            : initial.threadCaptureResult;
        if (event) state.emitThreadEvent(event);
        return event;
      },
      captureScreenshotForAsk: async () => {
        state.captureScreenshotForAskCalls += 1;
        const event = initial.threadCaptureResult;
        if (event === null) return null;
        return {
          imageRef: event?.kind === "screen" ? event.imageRef : "screenshots/ask-capture.png",
        };
      },
      onScreenshotCaptured: (listener) => {
        screenshotCapturedListeners.add(listener);
        return () => screenshotCapturedListeners.delete(listener);
      },
      onEventAppended: (listener) => {
        threadEventListeners.add(listener);
        return () => threadEventListeners.delete(listener);
      },
      // Deterministic, purely a function of imageRef — real pixel content is
      // never relevant to a test; what matters is that two calls with the
      // same imageRef agree (see thread-view.equivalence.test.tsx).
      getScreenshot: async (imageRef: string) =>
        `data:image/png;base64,${btoa(imageRef).slice(0, 24)}`,
    },
    ask: {
      ask: async (request: AskRequest) => {
        state.askCalls = [...state.askCalls, request];
        const askId = `fake-ask-${state.askCalls.length}`;
        const scripted = initial.askEvents ?? [
          {
            type: "done" as const,
            model: "gemini-2.5-flash",
            text: "A fake answer.",
            finishReason: "stop" as const,
          },
        ];
        // A macrotask, not a same-tick microtask: a `queueMicrotask` here
        // would run *before* the caller's own `.then()` on this async
        // function's returned promise (that reaction is only enqueued once
        // this function returns, so it always lands behind a microtask
        // queued from inside the function body) — which would deliver every
        // chunk before `use-ask.ts` has recorded the askId to accept them.
        // `setTimeout` genuinely orders after that, matching real IPC's
        // "the invoke response always arrives before any broadcast" timing
        // (see `use-ask.ts`'s own doc comment on `activeAskId`).
        setTimeout(() => {
          for (const event of scripted) {
            for (const listener of askChunkListeners) listener({ askId, event });
          }
        }, 0);
        return { askId };
      },
      onChunk: (listener) => {
        askChunkListeners.add(listener);
        return () => askChunkListeners.delete(listener);
      },
      resolvePending: async (askId, decision) => {
        state.resolvePendingCalls = [...state.resolvePendingCalls, { askId, decision }];
      },
      cancel: async (askId) => {
        state.cancelCalls = [...state.cancelCalls, askId];
      },
      // Main's broker, faked at its own boundary: the composer window never
      // sees the capture owner, only the answer main relayed back from it.
      // Read at call time, not seeded once, so a session started or closed
      // mid-test changes the answer exactly as the real broker's own
      // `isSessionActive()` check does.
      requestCaptureCutoff: async () =>
        "captureCutoff" in initial
          ? (initial.captureCutoff ?? null)
          : state.currentSession
            ? DEFAULT_CAPTURE_CUTOFF
            : null,
      onCutoffRequest: (listener) => {
        cutoffRequestListeners.add(listener);
        return () => cutoffRequestListeners.delete(listener);
      },
      provideCutoff: async (reply) => {
        state.cutoffReplies = [...state.cutoffReplies, reply];
      },
      onAskAboutTheCall: (listener) => {
        askAboutTheCallListeners.add(listener);
        return () => askAboutTheCallListeners.delete(listener);
      },
      onAnalyzeScreen: (listener) => {
        analyzeScreenListeners.add(listener);
        return () => analyzeScreenListeners.delete(listener);
      },
      runAboutTheCall: async () => {
        state.askRunAboutTheCallCalls += 1;
      },
    },
    recap: {
      generate: async (request: RecapGenerateRequest) => {
        state.recapCalls = [...state.recapCalls, request];
        const recapId = `fake-recap-${state.recapCalls.length}`;
        const scripted = initial.recapEvents ?? [{ type: "done" as const }];
        // A macrotask, matching `ask.ask()`'s own timing — see its doc
        // comment for why this must not be a same-tick microtask.
        setTimeout(() => {
          for (const event of scripted) {
            for (const listener of recapEventListeners) listener({ recapId, event });
          }
          if (initial.recapResult) state.emitThreadEvent(initial.recapResult);
        }, 0);
        return {
          recapId,
          alreadyRunning: initial.recapAlreadyRunning ?? false,
        };
      },
      onEvent: (listener) => {
        recapEventListeners.add(listener);
        return () => recapEventListeners.delete(listener);
      },
      resolvePending: async (recapId, decision) => {
        state.recapResolvePendingCalls = [...state.recapResolvePendingCalls, { recapId, decision }];
      },
    },
    transcription: {
      submitSegment: async (segment) => {
        state.submittedSegments = [...state.submittedSegments, segment];
        return { accepted: true };
      },
      getState: async () => state.transcriptionState,
      onStateChanged: (listener) => {
        transcriptionStateListeners.add(listener);
        return () => transcriptionStateListeners.delete(listener);
      },
      onFlushRequest: (listener) => {
        flushRequestListeners.add(listener);
        return () => flushRequestListeners.delete(listener);
      },
      flushComplete: async (reply) => {
        state.flushCompletes = [...state.flushCompletes, reply];
      },
      reportCaptureState: async (report) => {
        state.captureStateReports = [...state.captureStateReports, report];
      },
      onPowerEvent: (listener) => {
        powerEventListeners.add(listener);
        return () => powerEventListeners.delete(listener);
      },
      submitPreview: async (preview) => {
        // Main refuses previews with the setting off.
        if (!state.settings.liveCaptions) {
          return { accepted: false, reason: "live captions are off" };
        }
        state.captionPreviews = [...state.captionPreviews, preview];
        return { accepted: true };
      },
      onLiveCaption: (listener) => {
        liveCaptionListeners.add(listener);
        return () => liveCaptionListeners.delete(listener);
      },
      retry: async () => {
        state.transcriptionRetryCalls += 1;
        return true;
      },
      getReplayFixtures: async () => initial.replayFixtures ?? [],
      // Installed unless a test says otherwise, so every test that does not
      // care about runtimes gets the ordinary case.
      engines: async () =>
        state.transcriptionEngines.map((engine) => ({
          ...engine,
          model: { ...engine.model },
        })),
      downloadModel: async (modelId: string): Promise<DownloadOutcome> => {
        state.transcriptionModelDownloadCalls = [...state.transcriptionModelDownloadCalls, modelId];
        const outcome = initial.transcriptionModelDownloadOutcome ?? {
          status: "done",
          path: `/fake/models/parakeet/${modelId}`,
        };
        const done = outcome.status === "done";
        state.transcriptionEngines = state.transcriptionEngines.map((engine) =>
          engine.model.id === modelId
            ? {
                ...engine,
                installed: done ? engine.model.engineReady : engine.installed,
                model: {
                  ...engine.model,
                  onDisk: done || engine.model.onDisk,
                  progress: null,
                  diskCheck: done ? null : engine.model.diskCheck,
                },
              }
            : engine,
        );
        return outcome;
      },
      cancelModelDownload: async (modelId: string): Promise<void> => {
        state.transcriptionModelCancelCalls = [...state.transcriptionModelCancelCalls, modelId];
      },
      onModelProgress: (listener: (progress: DownloadProgress) => void) => {
        transcriptionModelProgressListeners.add(listener);
        return () => transcriptionModelProgressListeners.delete(listener);
      },
    },
    credentials: {
      geminiHasKey: async () => state.geminiHasKey,
      geminiSetKey: async () => {
        state.geminiHasKey = true;
      },
      geminiClearKey: async () => {
        state.geminiHasKey = false;
      },
      geminiVerifyKey: async () =>
        state.geminiHasKey
          ? (initial.geminiVerifyResult ?? {
              ok: true,
              model: "gemini-3.8-flash",
            })
          : { ok: false, message: "No Gemini API key is stored on this Mac." },
      openaiHasKey: async () => state.openaiHasKey,
      openaiSetKey: async () => {
        state.openaiHasKey = true;
      },
      openaiClearKey: async () => {
        state.openaiHasKey = false;
      },
      openaiVerifyKey: async () =>
        state.openaiHasKey
          ? { ok: true as const, model: "gpt-6.1-sol" }
          : {
              ok: false as const,
              message: "No OpenAI API key is stored on this Mac.",
            },
      anthropicHasKey: async () => state.anthropicHasKey,
      anthropicSetKey: async () => {
        state.anthropicHasKey = true;
      },
      anthropicClearKey: async () => {
        state.anthropicHasKey = false;
      },
      anthropicVerifyKey: async () =>
        state.anthropicHasKey
          ? { ok: true as const, model: "claude-sonnet-5-5" }
          : {
              ok: false as const,
              message: "No Anthropic API key is stored on this Mac.",
            },
    },
    session: {
      getCurrent: async () => state.currentSession,
      start: async (profileSlug: string, settings?: SessionSettings) => {
        state.sessionStartCalls = [...state.sessionStartCalls, profileSlug];
        state.sessionStarts = [...state.sessionStarts, { profileSlug, settings }];
        const sessionId = `fake-session-${state.sessionStartCalls.length}`;
        const session: CurrentSession = {
          sessionId,
          profileSlug,
          startedAt: DEFAULT_SESSION_STARTED_AT,
          settings: settings ?? state.defaultSessionSettings,
        };
        state.currentSession = session;
        for (const listener of sessionChangedListeners) listener(session);
        return { sessionId };
      },
      close: async () => {
        state.sessionCloseCalls += 1;
        const closed = state.currentSession;
        state.currentSession = null;
        for (const listener of sessionChangedListeners) listener(null);
        if (!closed) return null;
        // Auto-delivered on a macrotask, matching `ask.ask()`'s own
        // "detached, reports back later" timing — never awaited by this
        // method itself, so a test asserting `close()` resolves promptly
        // never accidentally waits on the digest too.
        const outcome: DigestRunOutcome = initial.digestOutcome ?? {
          kind: "complete",
          summary: "A fake digest.",
        };
        setTimeout(() => {
          state.emitDigestStarted(closed.sessionId);
          setTimeout(() => {
            state.emitDigestFinished({ sessionId: closed.sessionId, outcome });
          }, 0);
        }, 0);
        return { sessionId: closed.sessionId };
      },
      continue: async (sessionId: string): Promise<ContinueSessionResult> => {
        state.sessionContinueCalls = [...state.sessionContinueCalls, sessionId];
        const call = state.sessionHistory.find((summary) => summary.sessionId === sessionId);
        const result: ContinueSessionResult =
          initial.continueResult ??
          (call ? { ok: true, sessionId } : { ok: false, reason: "not-found" });
        if (result.ok && call) {
          const partIndex = call.parts?.length ?? 1;
          const session: CurrentSession = {
            sessionId,
            profileSlug: call.profileSlug,
            startedAt: call.startedAt,
            settings: state.defaultSessionSettings,
            partIndex,
            partStartedAt: DEFAULT_SESSION_STARTED_AT,
          };
          state.currentSession = session;
          for (const listener of sessionChangedListeners) listener(session);
        }
        return result;
      },
      onDigestStarted: (listener) => {
        digestStartedListeners.add(listener);
        return () => digestStartedListeners.delete(listener);
      },
      onDigestFinished: (listener) => {
        digestFinishedListeners.add(listener);
        return () => digestFinishedListeners.delete(listener);
      },
      listHistory: async () => state.sessionHistory,
      getEvents: async (sessionId: string) => initial.sessionEventsBySessionId?.[sessionId] ?? [],
      getDigest: async (sessionId: string) => initial.sessionDigestBySessionId?.[sessionId] ?? null,
      generateDigest: async (sessionId: string) => {
        state.generateDigestCalls = [...state.generateDigestCalls, sessionId];
        return initial.generateDigestRefusal ? { refused: initial.generateDigestRefusal } : {};
      },
      redigestFailed: async () => {
        state.redigestFailedCalls += 1;
        const refused = initial.redigestRefused ?? [];
        const refusedIds = new Set(refused.map((entry) => entry.sessionId));
        return {
          sessionIds: state.sessionHistory
            .filter((session) => digestAwaitsRetry(session.digest))
            .map((session) => session.sessionId)
            .filter((id) => !refusedIds.has(id)),
          refused,
        };
      },
      resummarize: async (sessionIds: string[]) => {
        state.resummarizeCalls = [...state.resummarizeCalls, sessionIds];
        const refused = initial.resummarizeRefused ?? [];
        const refusedIds = new Set(refused.map((entry) => entry.sessionId));
        return { sessionIds: sessionIds.filter((id) => !refusedIds.has(id)), refused };
      },
      onChanged: (listener) => {
        sessionChangedListeners.add(listener);
        return () => sessionChangedListeners.delete(listener);
      },
      assignMeeting: async (sessionIds: string[], meetingSlug: string | null) => {
        state.assignMeetingCalls = [...state.assignMeetingCalls, { sessionIds, meetingSlug }];
        state.sessionHistory = state.sessionHistory.map((session) =>
          sessionIds.includes(session.sessionId) ? { ...session, meetingSlug } : session,
        );
        state.emitHistoryChanged();
      },
      delete: async (sessionIds: string[]) => {
        state.deleteSessionCalls = [...state.deleteSessionCalls, sessionIds];
        state.sessionHistory = state.sessionHistory.filter(
          (session) => !sessionIds.includes(session.sessionId),
        );
        state.emitHistoryChanged();
      },
      onHistoryChanged: (listener) => {
        historyChangedListeners.add(listener);
        return () => historyChangedListeners.delete(listener);
      },
    },
    meetings: {
      list: async () => state.meetings,
      create: async (name: string) => {
        state.createMeetingCalls = [...state.createMeetingCalls, name];
        const base = deriveProfileSlug(name) || "thread";
        let slug = base;
        for (let n = 2; state.meetings.some((meeting) => meeting.slug === slug); n += 1) {
          slug = `${base}-${n}`;
        }
        const meeting: MeetingDto = {
          slug,
          name: name.trim(),
          createdAt: state.meetings.length + 1,
        };
        state.meetings = [...state.meetings, meeting];
        state.emitMeetingsChanged();
        return meeting;
      },
      rename: async (slug: string, name: string) => {
        state.renameMeetingCalls = [...state.renameMeetingCalls, { slug, name }];
        const existing = state.meetings.find((meeting) => meeting.slug === slug);
        if (!existing) throw new Error(`no thread ${slug}`);
        const renamed = { ...existing, name: name.trim() };
        state.meetings = state.meetings.map((meeting) =>
          meeting.slug === slug ? renamed : meeting,
        );
        state.emitMeetingsChanged();
        return renamed;
      },
      delete: async (slug: string) => {
        state.deleteMeetingCalls = [...state.deleteMeetingCalls, slug];
        state.meetings = state.meetings.filter((meeting) => meeting.slug !== slug);
        state.sessionHistory = state.sessionHistory.map((session) =>
          session.meetingSlug === slug ? { ...session, meetingSlug: null } : session,
        );
        state.emitMeetingsChanged();
        state.emitHistoryChanged();
      },
      onChanged: (listener) => {
        meetingsChangedListeners.add(listener);
        return () => meetingsChangedListeners.delete(listener);
      },
    },
    scripts: {
      list: async () => [...state.scripts].sort((a, b) => b.lastUsedAt - a.lastUsedAt),
      get: async (filename: string) =>
        state.scripts.find((script) => script.filename === filename) ?? null,
      save: async (input: SaveScriptInput) => {
        state.saveScriptCalls = [...state.saveScriptCalls, input];
        const title = input.title.trim();
        if (title === "") {
          return { ok: false, error: { kind: "invalid", message: "A script needs a title." } };
        }
        const existing =
          input.filename === null
            ? undefined
            : state.scripts.find((script) => script.filename === input.filename);
        if (input.filename !== null && !existing) {
          return { ok: false, error: { kind: "not-found", message: "No such script." } };
        }
        if (existing && existing.revision !== input.expectedRevision) {
          return {
            ok: false,
            error: { kind: "revision-conflict", message: "This script changed outside the app." },
            current: existing,
          };
        }
        const filename =
          existing && `${title}.md` === existing.filename
            ? existing.filename
            : freeScriptFilename(title, existing?.filename);
        const saved: ScriptDto = {
          filename,
          title: filename.slice(0, -".md".length),
          content: input.content,
          revision: `rev-${nextScriptTime()}`,
          lastUsedAt: scriptClock,
        };
        state.scripts = [
          ...state.scripts.filter((script) => script.filename !== existing?.filename),
          saved,
        ];
        state.emitScriptsChanged();
        return { ok: true, value: saved };
      },
      delete: async ({ filename, confirmed }) => {
        if (!confirmed) {
          return { ok: false, error: { kind: "invalid", message: "Needs confirmation." } };
        }
        state.deleteScriptCalls = [...state.deleteScriptCalls, filename];
        state.scripts = state.scripts.filter((script) => script.filename !== filename);
        state.emitScriptsChanged();
        return { ok: true, value: undefined };
      },
      markUsed: async (filename: string) => {
        state.markScriptUsedCalls = [...state.markScriptUsedCalls, filename];
        const at = nextScriptTime();
        state.scripts = state.scripts.map((script) =>
          script.filename === filename ? { ...script, lastUsedAt: at } : script,
        );
        state.emitScriptsChanged();
      },
      onChanged: (listener) => {
        scriptsChangedListeners.add(listener);
        return () => scriptsChangedListeners.delete(listener);
      },
    },
    account: {
      get: async () => state.account,
      startSignIn: async () => {
        state.accountCalls = [...state.accountCalls, "startSignIn"];
        state.emitAccountChanged({
          ...state.account,
          state: { status: "waiting-browser", expiresAt: Date.now() + 5 * 60_000 },
        });
        return state.account;
      },
      useCode: async (code) => {
        state.accountCalls = [...state.accountCalls, `useCode:${code}`];
        state.emitAccountChanged(
          code === FAKE_VALID_CODE
            ? {
                ...state.account,
                state: {
                  status: "signed-in",
                  user: { email: "ana@example.com", name: "Ana Quispe" },
                  entitlements: {
                    plan: { kind: "cloud", status: "trial", trialEndsAt: null },
                    cloud: { status: "untracked" },
                  },
                },
              }
            : { ...state.account, state: { status: "signed-out", lastFailure: "invalid-code" } },
        );
        return state.account;
      },
      cancelSignIn: async () => {
        state.accountCalls = [...state.accountCalls, "cancelSignIn"];
        state.emitAccountChanged({
          ...state.account,
          state: { status: "signed-out", lastFailure: null },
        });
        return state.account;
      },
      signOut: async () => {
        state.accountCalls = [...state.accountCalls, "signOut"];
        state.emitAccountChanged({
          ...state.account,
          state: { status: "signed-out", lastFailure: null },
        });
        return state.account;
      },
      openWeb: async (target) => {
        state.accountCalls = [...state.accountCalls, `openWeb:${target}`];
      },
      onChanged: (listener) => {
        accountChangedListeners.add(listener);
        return () => accountChangedListeners.delete(listener);
      },
    },
    freeSessions: {
      get: async () => state.freeSessions,
      onChanged: (listener) => {
        freeSessionsListeners.add(listener);
        return () => freeSessionsListeners.delete(listener);
      },
    },
    sessionWindow: {
      setLayout: async (layout: SessionWindowLayout) => {
        state.layouts = [...state.layouts, layout];
      },
      getSide: async () => state.railSide,
      onSideChanged: (listener) => {
        railSideListeners.add(listener);
        return () => railSideListeners.delete(listener);
      },
    },
    panel: {
      collapse: async () => {
        state.panelCollapseCalls += 1;
      },
      isVisible: async () => state.panelVisible,
      onVisibilityChanged: (listener) => {
        panelVisibilityListeners.add(listener);
        return () => panelVisibilityListeners.delete(listener);
      },
      getMoved: async () => state.panelMoved,
      onMovedChanged: (listener) => {
        panelMovedListeners.add(listener);
        return () => panelMovedListeners.delete(listener);
      },
      returnToRail: async () => {
        state.returnToRailCalls += 1;
      },
      showTab: async (tab: PanelTab) => {
        state.showTabCalls = [...state.showTabCalls, tab];
      },
      onSelectTab: (listener) => {
        selectTabListeners.add(listener);
        return () => selectTabListeners.delete(listener);
      },
      reportTab: async (tab: PanelTab) => {
        state.reportedTabs = [...state.reportedTabs, tab];
      },
      getTab: async () => state.panelTab,
      onTabChanged: (listener) => {
        panelTabListeners.add(listener);
        return () => panelTabListeners.delete(listener);
      },
    },
    railPopover: {
      open: async (request: RailPopoverOpenRequest) => {
        state.railPopoverOpens = [...state.railPopoverOpens, request];
        return initial.railPopoverOpens ?? true;
      },
      update: async (content: RailPopoverContent) => {
        state.railPopoverUpdates = [...state.railPopoverUpdates, content];
      },
      close: async (reason?: "escape" | "request") => {
        state.railPopoverCloses = [...state.railPopoverCloses, reason ?? "request"];
      },
      getState: async () => state.railPopoverState,
      onState: (listener) => {
        railPopoverStateListeners.add(listener);
        return () => railPopoverStateListeners.delete(listener);
      },
      reportHeight: async (height: number) => {
        state.railPopoverHeights = [...state.railPopoverHeights, height];
      },
      select: async (selection: RailPopoverSelection) => {
        state.railPopoverSelections = [...state.railPopoverSelections, selection];
      },
      onSelected: (listener) => {
        railPopoverSelectedListeners.add(listener);
        return () => railPopoverSelectedListeners.delete(listener);
      },
      onClosed: (listener) => {
        railPopoverClosedListeners.add(listener);
        return () => railPopoverClosedListeners.delete(listener);
      },
      openSoundSettings: async () => {
        state.soundSettingsCalls += 1;
      },
    },
    checklist: {
      get: async (sessionId: string) => {
        if (!state.checklists[sessionId]) {
          const slug = state.currentSession?.profileSlug;
          const text = slug ? (state.profiles[slug]?.checklistText ?? "") : "";
          state.checklists[sessionId] = text
            .split("\n")
            .map((line) => line.replace(/^[-*]\s+/, "").trim())
            .filter((line) => line.length > 0)
            .map((line, index) => ({
              id: `p-${index}`,
              text: line,
              done: false,
              source: "profile" as const,
            }));
        }
        return {
          sessionId,
          items: state.checklists[sessionId]!.map((item) => ({ ...item })),
        };
      },
      toggle: async (sessionId: string, itemId: string) => {
        const current = (await api.checklist.get(sessionId))!.items;
        const items = current.map((item) =>
          item.id === itemId ? { ...item, done: !item.done } : item,
        );
        state.emitChecklistChanged({ sessionId, items });
        return { sessionId, items };
      },
      add: async (sessionId: string, text: string) => {
        const current = (await api.checklist.get(sessionId))!.items;
        const trimmed = text.trim();
        if (trimmed.length === 0) return { sessionId, items: current };
        const items = [
          ...current,
          {
            id: `s-${current.length + 1}`,
            text: trimmed,
            done: false,
            source: "session" as const,
          },
        ];
        state.emitChecklistChanged({ sessionId, items });
        return { sessionId, items };
      },
      onChanged: (listener) => {
        checklistListeners.add(listener);
        return () => checklistListeners.delete(listener);
      },
    },
    llmModels: {
      list: async () => state.llmModels.map((model) => ({ ...model })),
      available: async () => initial.llmReasoningAvailable ?? false,
      download: async (modelId: string): Promise<DownloadOutcome> => {
        state.llmModelDownloadCalls = [...state.llmModelDownloadCalls, modelId];
        const outcome = initial.llmModelDownloadOutcomes?.[modelId] ?? {
          status: "done",
          path: `/fake/llm-models/${modelId}`,
        };
        state.llmModels = state.llmModels.map((model) =>
          model.entry.id === modelId
            ? {
                ...model,
                onDisk: outcome.status === "done" ? true : model.onDisk,
                progress: null,
              }
            : model,
        );
        return outcome;
      },
      cancel: async (modelId: string): Promise<void> => {
        state.llmModelCancelCalls = [...state.llmModelCancelCalls, modelId];
        state.llmModels = state.llmModels.map((model) =>
          model.entry.id === modelId ? { ...model, progress: null } : model,
        );
      },
      onProgress: (listener: (progress: DownloadProgress) => void) => {
        llmModelsProgressListeners.add(listener);
        return () => llmModelsProgressListeners.delete(listener);
      },
    },
    log: {
      record: (input) => {
        state.logRecords = [...state.logRecords, input];
      },
    },
    // Call audio (`call-audio.ts`): a store-less fake. By default no call has
    // audio and every write is accepted; `callAudioManifests`/`callAudioFiles`
    // seed a stored call's audio for the Call replay tests.
    callAudio: {
      beginPart: async () => ({ partIndex: 0 }),
      write: async () => {},
      endPart: async () => {},
      getManifest: async (sessionId: string) => state.callAudioManifests[sessionId] ?? null,
      read: async (input) => {
        state.callAudioReadCalls = [
          ...state.callAudioReadCalls,
          {
            sessionId: input.sessionId,
            file: input.file,
            offset: input.offset,
            length: input.length,
          },
        ];
        const bytes = initial.callAudioFiles?.[input.sessionId]?.[input.file];
        if (!bytes) return new Uint8Array(0);
        return bytes.slice(input.offset, input.offset + input.length);
      },
      delete: async (sessionId: string) => {
        state.callAudioDeleteCalls = [...state.callAudioDeleteCalls, sessionId];
        const manifest = state.callAudioManifests[sessionId];
        if (manifest) {
          state.callAudioManifests[sessionId] = {
            ...manifest,
            status: "deleted",
            deletedAt: Date.now(),
            deleteReason: "user",
          };
        }
        for (const listener of callAudioChangedListeners) listener(sessionId);
      },
      saveExport: async (input) => {
        state.saveExportCalls = [...state.saveExportCalls, input];
        return (
          initial.saveExportResult ?? { savedTo: `/Users/test/Downloads/${input.suggestedName}` }
        );
      },
      onChanged: (listener: (sessionId: string) => void) => {
        callAudioChangedListeners.add(listener);
        return () => callAudioChangedListeners.delete(listener);
      },
    },
    sessionReview: {
      get: async (sessionId: string) => state.sessionReviews[sessionId] ?? emptySessionReview(),
      patch: async (input: SessionReviewPatch) => {
        state.sessionReviewPatches = [...state.sessionReviewPatches, input];
        const current = state.sessionReviews[input.sessionId] ?? emptySessionReview();
        const flagged = { ...current.flagged };
        const edits = { ...current.edits };
        if (input.flagged === true) flagged[input.key] = true;
        if (input.flagged === false) delete flagged[input.key];
        if (typeof input.editedText === "string") edits[input.key] = input.editedText;
        if (input.editedText === null) delete edits[input.key];
        const next: SessionReview = { version: 1, flagged, edits };
        state.sessionReviews[input.sessionId] = next;
        return next;
      },
    },
    sessionSpeakers: {
      get: async (sessionId: string) => state.sessionSpeakers[sessionId] ?? emptySessionSpeakers(),
      patch: async (input: SessionSpeakersPatch) => {
        state.sessionSpeakerPatches = [...state.sessionSpeakerPatches, input];
        const current = state.sessionSpeakers[input.sessionId] ?? emptySessionSpeakers();
        const next = applySpeakerPatch(current, input);
        state.sessionSpeakers = { ...state.sessionSpeakers, [input.sessionId]: next };
        for (const listener of sessionSpeakersChangedListeners) listener(input.sessionId);
        return next;
      },
      suggestions: async (request: SpeakerSuggestionsRequest) => {
        state.sessionSpeakerSuggestionsCalls = [...state.sessionSpeakerSuggestionsCalls, request];
        return [];
      },
      onChanged: (listener: (sessionId: string) => void) => {
        sessionSpeakersChangedListeners.add(listener);
        return () => sessionSpeakersChangedListeners.delete(listener);
      },
      ...initial.sessionSpeakers,
    },
    diarization: {
      modelStatus: async () => ({
        ...state.diarizationModelState,
        progress: state.diarizationModelState.progress
          ? { ...state.diarizationModelState.progress }
          : null,
      }),
      downloadModel: async (): Promise<DownloadOutcome> => {
        state.diarizationModelDownloadCalls += 1;
        state.diarizationModelState = {
          ...state.diarizationModelState,
          installed: true,
          progress: null,
        };
        return { status: "done", path: "/fake/models/diarization/sherpa-diarization-v1" };
      },
      cancelModelDownload: async () => {
        state.diarizationModelCancelCalls += 1;
        state.diarizationModelState = { ...state.diarizationModelState, progress: null };
      },
      onModelProgress: (listener: (progress: DownloadProgress) => void) => {
        diarizationModelProgressListeners.add(listener);
        return () => diarizationModelProgressListeners.delete(listener);
      },
      redetect: async (request: DiarizationRedetectRequest) => {
        state.diarizationRedetects = [...state.diarizationRedetects, request];
      },
      ...initial.diarization,
    },
    callRecap: {
      get: async (sessionId: string, version?: number) => {
        state.callRecapGetCalls = [
          ...state.callRecapGetCalls,
          version === undefined ? { sessionId } : { sessionId, version },
        ];
        const recapState = state.callRecapStates[sessionId] ?? {
          latestVersion: 0,
          status: "not-started" as const,
          attempts: 0,
        };
        const files = state.callRecapFiles[sessionId] ?? [];
        const wanted = version ?? recapState.latestVersion;
        return {
          state: recapState,
          recap: files.find((file) => file.version === wanted) ?? null,
          versions: files.map((file) => file.version).sort((a, b) => a - b),
        };
      },
      listVersions: async (sessionId: string) =>
        (state.callRecapFiles[sessionId] ?? []).map((file) => file.version).sort((a, b) => a - b),
      regenerate: async (sessionId: string) => {
        state.callRecapRegenerateCalls = [...state.callRecapRegenerateCalls, sessionId];
        if (initial.callRecapRegenerateRefusal) {
          return { started: false, refused: initial.callRecapRegenerateRefusal };
        }
        const started = initial.callRecapRegenerateStarts ?? true;
        if (started) {
          const current = state.callRecapStates[sessionId] ?? {
            latestVersion: 0,
            status: "not-started" as const,
            attempts: 0,
          };
          state.callRecapStates[sessionId] = { ...current, status: "generating", attempts: 0 };
          for (const listener of callRecapStartedListeners) listener(sessionId);
        }
        return { started };
      },
      ensure: async (sessionIds?: string[]) => {
        state.callRecapEnsureCalls = [...state.callRecapEnsureCalls, sessionIds];
        return { queued: [] };
      },
      onStarted: (listener: (sessionId: string) => void) => {
        callRecapStartedListeners.add(listener);
        return () => callRecapStartedListeners.delete(listener);
      },
      onFinished: (listener: (payload: CallRecapFinishedPayload) => void) => {
        callRecapFinishedListeners.add(listener);
        return () => callRecapFinishedListeners.delete(listener);
      },
    },
    sync: {
      getStatus: async () => state.syncStatus,
      setEnabled: async (enabled: boolean) => {
        state.syncCalls = [...state.syncCalls, `setEnabled:${enabled}`];
        state.emitSyncChanged({ enabled: enabled && state.syncStatus.available });
        return state.syncStatus;
      },
      syncNow: async () => {
        state.syncCalls = [...state.syncCalls, "syncNow"];
        return state.syncStatus;
      },
      resolveConflict: async (conflictId: string, choice: SyncConflictChoice) => {
        state.syncCalls = [...state.syncCalls, `resolveConflict:${conflictId}:${choice}`];
        state.emitSyncChanged({
          conflicts: state.syncStatus.conflicts.filter((conflict) => conflict.id !== conflictId),
        });
        return state.syncStatus;
      },
      deleteRemote: async () => {
        state.syncCalls = [...state.syncCalls, "deleteRemote"];
        state.emitSyncChanged({ enabled: false, conflicts: [] });
        return state.syncStatus;
      },
      onChanged: (listener: (status: SyncStatusDto) => void) => {
        syncChangedListeners.add(listener);
        return () => syncChangedListeners.delete(listener);
      },
    },
  };

  function lockedResult(): {
    ok: false;
    error: { kind: "locked"; message: string };
  } {
    return {
      ok: false,
      error: { kind: "locked", message: "locked while a session is running" },
    };
  }

  window.api = api;
  return state;
}
