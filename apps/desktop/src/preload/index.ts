import { contextBridge, ipcRenderer } from "electron";
import { electronAPI } from "@electron-toolkit/preload";
import {
  IPC_CHANNELS,
  type AccountSnapshot,
  type AccountWebTarget,
  type AppSettings,
  type AskCutoffReply,
  type AskCutoffRequest,
  type AskPendingDecision,
  type AskRequest,
  type AskStreamEvent,
  type CallAudioBeginPartInput,
  type CallAudioEndPartInput,
  type CallAudioReadInput,
  type CallAudioWriteInput,
  type SaveExportInput,
  type SessionReviewPatch,
  type SessionSpeakersPatch,
  type SpeakerSuggestionsRequest,
  type CallRecapFinishedPayload,
  type CaptureStateReport,
  type CaptureVisibilityStatus,
  type CreateProfileInput,
  type CurrentSession,
  type DeleteProfileInput,
  type DeleteProfileNoteInput,
  type DesktopApi,
  type DiarizationModelState,
  type DiarizationRedetectRequest,
  type DownloadOutcome,
  type DownloadProgress,
  type FlushComplete,
  type FlushRequest,
  type FreeSessionsView,
  type CaptionPreview,
  type LiveCaptionUpdate,
  type PowerEvent,
  type LlmModelState,
  type LogFields,
  type LogLevel,
  type LogRecord,
  type PanelTab,
  type PermissionKind,
  type RailPopoverCloseReason,
  type UpdateStatus,
  type RailPopoverContent,
  type RailPopoverOpenRequest,
  type RailPopoverSelection,
  type RailPopoverState,
  type RailSide,
  type RecapGenerateRequest,
  type RecapStreamEvent,
  type SessionChecklistSnapshot,
  type SessionDigestFinishedPayload,
  type SessionEvent,
  type SessionSettings,
  type SessionWindowLayout,
  type ShortcutAction,
  type ShortcutSettings,
  type SubmittedSegment,
  type SyncConflictChoice,
  type SyncStatusDto,
  type TranscriptionEngineState,
  type UpdateProfileChecklistInput,
  type UpdateProfileDocumentInput,
  type UpdateProfileNoteInput,
} from "@shared/types";

/**
 * The whole surface the renderer gets. Each method is a thin `invoke` — no
 * logic here, because code in the preload runs with Node privileges and
 * anything it exposes is reachable from page scripts. `IPC_CHANNELS` and
 * `DesktopApi` (`src/shared/types`) are the single source of truth on both
 * sides of this boundary: a channel used here that main never registers a
 * handler for compiles fine but fails at runtime, which is why every channel
 * this file calls has a matching `ipcMain.handle` in `src/main/ipc/*`.
 */
const api: DesktopApi = {
  app: {
    getVersion: () => ipcRenderer.invoke(IPC_CHANNELS.appGetVersion),
    showBase: () => ipcRenderer.invoke(IPC_CHANNELS.appShowBase),
    getPlatform: () => ipcRenderer.invoke(IPC_CHANNELS.appGetPlatform),
  },
  updates: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.updatesGetStatus),
    check: () => ipcRenderer.invoke(IPC_CHANNELS.updatesCheck),
    install: () => ipcRenderer.invoke(IPC_CHANNELS.updatesInstall),
    onStatus: (listener: (status: UpdateStatus) => void) => {
      const handler = (_event: unknown, status: UpdateStatus): void => listener(status);
      ipcRenderer.on(IPC_CHANNELS.updatesStatusChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.updatesStatusChanged, handler);
    },
  },
  notices: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.noticesGet),
  },
  mainWindow: {
    setMode: (mode) => ipcRenderer.invoke(IPC_CHANNELS.mainWindowSetMode, mode),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGet),
    update: (patch: Partial<AppSettings>) => ipcRenderer.invoke(IPC_CHANNELS.settingsUpdate, patch),
    onChanged: (listener: (settings: AppSettings) => void) => {
      // Wrap the listener so the renderer never sees Electron's IpcRendererEvent,
      // and hand back an unsubscribe rather than exposing removeListener.
      const handler = (_event: unknown, settings: AppSettings): void => listener(settings);
      ipcRenderer.on(IPC_CHANNELS.settingsChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.settingsChanged, handler);
    },
  },
  overlay: {
    getCaptureVisibility: () => ipcRenderer.invoke(IPC_CHANNELS.overlayGetCaptureVisibility),
    setCaptureVisible: (visible: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.overlaySetCaptureVisible, visible),
    onCaptureVisibilityChanged: (listener: (status: CaptureVisibilityStatus) => void) => {
      const handler = (_event: unknown, status: CaptureVisibilityStatus): void => listener(status);
      ipcRenderer.on(IPC_CHANNELS.overlayCaptureVisibilityChanged, handler);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.overlayCaptureVisibilityChanged, handler);
    },
    getClickThrough: () => ipcRenderer.invoke(IPC_CHANNELS.overlayGetClickThrough),
    setClickThrough: (enabled: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.overlaySetClickThrough, enabled),
    onClickThroughChanged: (listener: (enabled: boolean) => void) => {
      const handler = (_event: unknown, enabled: boolean): void => listener(enabled);
      ipcRenderer.on(IPC_CHANNELS.overlayClickThroughChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.overlayClickThroughChanged, handler);
    },
  },
  shortcuts: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.shortcutsGet),
    update: (action: ShortcutAction, accelerator: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.shortcutsUpdate, { action, accelerator }),
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.shortcutsGetStatus),
    suspend: () => ipcRenderer.invoke(IPC_CHANNELS.shortcutsSuspend),
    resume: () => ipcRenderer.invoke(IPC_CHANNELS.shortcutsResume),
    onChanged: (listener: (shortcuts: ShortcutSettings) => void) => {
      const handler = (_event: unknown, shortcuts: ShortcutSettings): void => listener(shortcuts);
      ipcRenderer.on(IPC_CHANNELS.shortcutsChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.shortcutsChanged, handler);
    },
  },
  permissions: {
    check: () => ipcRenderer.invoke(IPC_CHANNELS.permissionsCheck),
    request: (kind: PermissionKind) => ipcRenderer.invoke(IPC_CHANNELS.permissionsRequest, kind),
    openSystemSettings: (kind: PermissionKind) =>
      ipcRenderer.invoke(IPC_CHANNELS.permissionsOpenSettings, kind),
  },
  capture: {
    listDisplays: () => ipcRenderer.invoke(IPC_CHANNELS.captureListDisplays),
    getScreenSource: (displayId?: string | null) =>
      ipcRenderer.invoke(IPC_CHANNELS.captureGetScreenSource, displayId),
    getSystemAudioStrategy: () => ipcRenderer.invoke(IPC_CHANNELS.captureGetSystemAudioStrategy),
    setSessionDisplay: (displayId: string | null) =>
      ipcRenderer.invoke(IPC_CHANNELS.captureSetSessionDisplay, displayId),
  },
  profiles: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.profilesList),
    get: (slug: string) => ipcRenderer.invoke(IPC_CHANNELS.profilesGet, slug),
    create: (input: CreateProfileInput) => ipcRenderer.invoke(IPC_CHANNELS.profilesCreate, input),
    updateDocument: (input: UpdateProfileDocumentInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.profilesUpdateDocument, input),
    updateChecklist: (input: UpdateProfileChecklistInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.profilesUpdateChecklist, input),
    updateNote: (input: UpdateProfileNoteInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.profilesUpdateNote, input),
    deleteNote: (input: DeleteProfileNoteInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.profilesDeleteNote, input),
    delete: (input: DeleteProfileInput) => ipcRenderer.invoke(IPC_CHANNELS.profilesDelete, input),
    isLocked: () => ipcRenderer.invoke(IPC_CHANNELS.profilesIsLocked),
  },
  thread: {
    getEvents: () => ipcRenderer.invoke(IPC_CHANNELS.threadGetEvents),
    captureScreenshot: () => ipcRenderer.invoke(IPC_CHANNELS.threadCaptureScreenshot),
    captureScreenshotForAsk: () => ipcRenderer.invoke(IPC_CHANNELS.threadCaptureScreenshotForAsk),
    onScreenshotCaptured: (listener: () => void) => {
      const handler = (): void => listener();
      ipcRenderer.on(IPC_CHANNELS.threadScreenshotCaptured, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.threadScreenshotCaptured, handler);
    },
    onEventAppended: (listener: (event: SessionEvent) => void) => {
      const handler = (_event: unknown, appended: SessionEvent): void => listener(appended);
      ipcRenderer.on(IPC_CHANNELS.threadEventAppended, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.threadEventAppended, handler);
    },
    getScreenshot: (imageRef: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.threadGetScreenshot, imageRef),
  },
  ask: {
    ask: (request: AskRequest) => ipcRenderer.invoke(IPC_CHANNELS.askAsk, request),
    onChunk: (listener: (payload: { askId: string; event: AskStreamEvent }) => void) => {
      const handler = (_event: unknown, payload: { askId: string; event: AskStreamEvent }): void =>
        listener(payload);
      ipcRenderer.on(IPC_CHANNELS.askChunk, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.askChunk, handler);
    },
    resolvePending: (askId: string, decision: AskPendingDecision) =>
      ipcRenderer.invoke(IPC_CHANNELS.askResolvePending, { askId, decision }),
    cancel: (askId: string) => ipcRenderer.invoke(IPC_CHANNELS.askCancel, { askId }),
    requestCaptureCutoff: () => ipcRenderer.invoke(IPC_CHANNELS.askRequestCutoff),
    onCutoffRequest: (listener: (request: AskCutoffRequest) => void) => {
      const handler = (_event: unknown, request: AskCutoffRequest): void => listener(request);
      ipcRenderer.on(IPC_CHANNELS.askCutoffRequest, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.askCutoffRequest, handler);
    },
    provideCutoff: (reply: AskCutoffReply) =>
      ipcRenderer.invoke(IPC_CHANNELS.askCutoffReply, reply),
    onAskAboutTheCall: (listener: () => void) => {
      const handler = (): void => listener();
      ipcRenderer.on(IPC_CHANNELS.askAboutTheCall, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.askAboutTheCall, handler);
    },
    onAnalyzeScreen: (listener: () => void) => {
      const handler = (): void => listener();
      ipcRenderer.on(IPC_CHANNELS.askAnalyzeScreen, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.askAnalyzeScreen, handler);
    },
    runAboutTheCall: () => ipcRenderer.invoke(IPC_CHANNELS.askRunAboutTheCall),
  },
  recap: {
    generate: (request: RecapGenerateRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.recapGenerate, request),
    onEvent: (listener: (payload: { recapId: string; event: RecapStreamEvent }) => void) => {
      const handler = (
        _event: unknown,
        payload: { recapId: string; event: RecapStreamEvent },
      ): void => listener(payload);
      ipcRenderer.on(IPC_CHANNELS.recapEvent, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.recapEvent, handler);
    },
    resolvePending: (recapId: string, decision: AskPendingDecision) =>
      ipcRenderer.invoke(IPC_CHANNELS.recapResolvePending, {
        recapId,
        decision,
      }),
  },
  transcription: {
    submitSegment: (segment: SubmittedSegment) =>
      ipcRenderer.invoke(IPC_CHANNELS.transcriptionSubmitSegment, segment),
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.transcriptionGetState),
    onStateChanged: (listener: (state: TranscriptionEngineState) => void) => {
      const handler = (_event: unknown, state: TranscriptionEngineState): void => listener(state);
      ipcRenderer.on(IPC_CHANNELS.transcriptionStateChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.transcriptionStateChanged, handler);
    },
    onFlushRequest: (listener: (request: FlushRequest) => void) => {
      const handler = (_event: unknown, request: FlushRequest): void => listener(request);
      ipcRenderer.on(IPC_CHANNELS.transcriptionFlushRequest, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.transcriptionFlushRequest, handler);
    },
    flushComplete: (reply: FlushComplete) =>
      ipcRenderer.invoke(IPC_CHANNELS.transcriptionFlushComplete, reply),
    reportCaptureState: (report: CaptureStateReport) =>
      ipcRenderer.invoke(IPC_CHANNELS.transcriptionReportCaptureState, report),
    retry: () => ipcRenderer.invoke(IPC_CHANNELS.transcriptionRetry),
    submitPreview: (preview: CaptionPreview) =>
      ipcRenderer.invoke(IPC_CHANNELS.transcriptionSubmitPreview, preview),
    onLiveCaption: (listener: (update: LiveCaptionUpdate) => void) => {
      const handler = (_event: unknown, update: LiveCaptionUpdate): void => listener(update);
      ipcRenderer.on(IPC_CHANNELS.transcriptionLiveCaption, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.transcriptionLiveCaption, handler);
    },
    onPowerEvent: (listener: (event: PowerEvent) => void) => {
      const handler = (_event: unknown, power: PowerEvent): void => listener(power);
      ipcRenderer.on(IPC_CHANNELS.transcriptionPowerEvent, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.transcriptionPowerEvent, handler);
    },
    getReplayFixtures: () => ipcRenderer.invoke(IPC_CHANNELS.transcriptionGetReplayFixtures),
    engines: () => ipcRenderer.invoke(IPC_CHANNELS.transcriptionEngines),
    downloadModel: (modelId: string) =>
      ipcRenderer.invoke(
        IPC_CHANNELS.transcriptionModelDownload,
        modelId,
      ) as Promise<DownloadOutcome>,
    cancelModelDownload: (modelId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.transcriptionModelCancel, modelId),
    onModelProgress: (listener: (progress: DownloadProgress) => void) => {
      const handler = (_event: unknown, progress: DownloadProgress): void => listener(progress);
      ipcRenderer.on(IPC_CHANNELS.transcriptionModelProgressChanged, handler);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.transcriptionModelProgressChanged, handler);
    },
  },
  credentials: {
    geminiHasKey: () => ipcRenderer.invoke(IPC_CHANNELS.credentialsGeminiHasKey),
    geminiSetKey: (apiKey: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.credentialsGeminiSetKey, apiKey),
    geminiClearKey: () => ipcRenderer.invoke(IPC_CHANNELS.credentialsGeminiClearKey),
    geminiVerifyKey: () => ipcRenderer.invoke(IPC_CHANNELS.credentialsGeminiVerifyKey),
    openaiHasKey: () => ipcRenderer.invoke(IPC_CHANNELS.credentialsOpenaiHasKey),
    openaiSetKey: (apiKey: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.credentialsOpenaiSetKey, apiKey),
    openaiClearKey: () => ipcRenderer.invoke(IPC_CHANNELS.credentialsOpenaiClearKey),
    openaiVerifyKey: () => ipcRenderer.invoke(IPC_CHANNELS.credentialsOpenaiVerifyKey),
    anthropicHasKey: () => ipcRenderer.invoke(IPC_CHANNELS.credentialsAnthropicHasKey),
    anthropicSetKey: (apiKey: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.credentialsAnthropicSetKey, apiKey),
    anthropicClearKey: () => ipcRenderer.invoke(IPC_CHANNELS.credentialsAnthropicClearKey),
    anthropicVerifyKey: () => ipcRenderer.invoke(IPC_CHANNELS.credentialsAnthropicVerifyKey),
  },
  session: {
    getCurrent: () => ipcRenderer.invoke(IPC_CHANNELS.sessionGetCurrent),
    start: (profileSlug: string, settings?: SessionSettings) =>
      ipcRenderer.invoke(IPC_CHANNELS.sessionStart, profileSlug, settings),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.sessionClose),
    continue: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.sessionContinue, sessionId),
    onDigestStarted: (listener: (sessionId: string) => void) => {
      const handler = (_event: unknown, sessionId: string): void => listener(sessionId);
      ipcRenderer.on(IPC_CHANNELS.sessionDigestStarted, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.sessionDigestStarted, handler);
    },
    onDigestFinished: (listener: (payload: SessionDigestFinishedPayload) => void) => {
      const handler = (_event: unknown, payload: SessionDigestFinishedPayload): void =>
        listener(payload);
      ipcRenderer.on(IPC_CHANNELS.sessionDigestFinished, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.sessionDigestFinished, handler);
    },
    listHistory: () => ipcRenderer.invoke(IPC_CHANNELS.sessionListHistory),
    getEvents: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.sessionGetEvents, sessionId),
    getDigest: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.sessionGetDigest, sessionId),
    generateDigest: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.sessionGenerateDigest, sessionId),
    redigestFailed: () => ipcRenderer.invoke(IPC_CHANNELS.sessionRedigestFailed),
    resummarize: (sessionIds: string[]) =>
      ipcRenderer.invoke(IPC_CHANNELS.sessionResummarize, sessionIds),
    onChanged: (listener: (session: CurrentSession | null) => void) => {
      const handler = (_event: unknown, session: CurrentSession | null): void => listener(session);
      ipcRenderer.on(IPC_CHANNELS.sessionChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.sessionChanged, handler);
    },
    assignMeeting: (sessionIds: string[], meetingSlug: string | null) =>
      ipcRenderer.invoke(IPC_CHANNELS.sessionAssignMeeting, sessionIds, meetingSlug),
    delete: (sessionIds: string[]) => ipcRenderer.invoke(IPC_CHANNELS.sessionDelete, sessionIds),
    onHistoryChanged: (listener: () => void) => {
      const handler = (): void => listener();
      ipcRenderer.on(IPC_CHANNELS.sessionHistoryChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.sessionHistoryChanged, handler);
    },
  },
  meetings: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.meetingsList),
    create: (name: string) => ipcRenderer.invoke(IPC_CHANNELS.meetingsCreate, name),
    rename: (slug: string, name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.meetingsRename, slug, name),
    delete: (slug: string) => ipcRenderer.invoke(IPC_CHANNELS.meetingsDelete, slug),
    onChanged: (listener: () => void) => {
      const handler = (): void => listener();
      ipcRenderer.on(IPC_CHANNELS.meetingsChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.meetingsChanged, handler);
    },
  },
  scripts: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.scriptsList),
    get: (filename: string) => ipcRenderer.invoke(IPC_CHANNELS.scriptsGet, filename),
    save: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptsSave, input),
    delete: (input) => ipcRenderer.invoke(IPC_CHANNELS.scriptsDelete, input),
    markUsed: (filename: string) => ipcRenderer.invoke(IPC_CHANNELS.scriptsMarkUsed, filename),
    onChanged: (listener: () => void) => {
      const handler = (): void => listener();
      ipcRenderer.on(IPC_CHANNELS.scriptsChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.scriptsChanged, handler);
    },
  },
  account: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.accountGet),
    startSignIn: () => ipcRenderer.invoke(IPC_CHANNELS.accountStartSignIn),
    useCode: (code: string) => ipcRenderer.invoke(IPC_CHANNELS.accountUseCode, code),
    cancelSignIn: () => ipcRenderer.invoke(IPC_CHANNELS.accountCancelSignIn),
    signOut: () => ipcRenderer.invoke(IPC_CHANNELS.accountSignOut),
    openWeb: (target: AccountWebTarget) => ipcRenderer.invoke(IPC_CHANNELS.accountOpenWeb, target),
    onChanged: (listener: (snapshot: AccountSnapshot) => void) => {
      const handler = (_event: unknown, snapshot: AccountSnapshot): void => listener(snapshot);
      ipcRenderer.on(IPC_CHANNELS.accountChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.accountChanged, handler);
    },
  },
  freeSessions: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.freeSessionsGet),
    onChanged: (listener: (view: FreeSessionsView) => void) => {
      const handler = (_event: unknown, view: FreeSessionsView): void => listener(view);
      ipcRenderer.on(IPC_CHANNELS.freeSessionsChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.freeSessionsChanged, handler);
    },
  },
  sessionWindow: {
    setLayout: (layout: SessionWindowLayout) =>
      ipcRenderer.invoke(IPC_CHANNELS.sessionWindowSetLayout, layout),
    getSide: () => ipcRenderer.invoke(IPC_CHANNELS.sessionWindowGetSide),
    onSideChanged: (listener: (side: RailSide) => void) => {
      const handler = (_event: unknown, side: RailSide): void => listener(side);
      ipcRenderer.on(IPC_CHANNELS.sessionWindowSideChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.sessionWindowSideChanged, handler);
    },
  },
  panel: {
    collapse: () => ipcRenderer.invoke(IPC_CHANNELS.panelCollapse),
    isVisible: () => ipcRenderer.invoke(IPC_CHANNELS.panelIsVisible),
    onVisibilityChanged: (listener: (visible: boolean) => void) => {
      const handler = (_event: unknown, visible: boolean): void => listener(visible);
      ipcRenderer.on(IPC_CHANNELS.panelVisibilityChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.panelVisibilityChanged, handler);
    },
    getMoved: () => ipcRenderer.invoke(IPC_CHANNELS.panelGetMoved),
    onMovedChanged: (listener: (moved: boolean) => void) => {
      const handler = (_event: unknown, moved: boolean): void => listener(moved);
      ipcRenderer.on(IPC_CHANNELS.panelMovedChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.panelMovedChanged, handler);
    },
    returnToRail: () => ipcRenderer.invoke(IPC_CHANNELS.panelReturnToRail),
    showTab: (tab: PanelTab) => ipcRenderer.invoke(IPC_CHANNELS.panelShowTab, tab),
    onSelectTab: (listener: (tab: PanelTab) => void) => {
      const handler = (_event: unknown, tab: PanelTab): void => listener(tab);
      ipcRenderer.on(IPC_CHANNELS.panelSelectTab, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.panelSelectTab, handler);
    },
    reportTab: (tab: PanelTab) => ipcRenderer.invoke(IPC_CHANNELS.panelReportTab, tab),
    getTab: () => ipcRenderer.invoke(IPC_CHANNELS.panelGetTab),
    onTabChanged: (listener: (tab: PanelTab) => void) => {
      const handler = (_event: unknown, tab: PanelTab): void => listener(tab);
      ipcRenderer.on(IPC_CHANNELS.panelTabChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.panelTabChanged, handler);
    },
  },
  railPopover: {
    open: (request: RailPopoverOpenRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.railPopoverOpen, request),
    update: (content: RailPopoverContent) =>
      ipcRenderer.invoke(IPC_CHANNELS.railPopoverUpdate, content),
    close: (reason?: "escape" | "request") =>
      ipcRenderer.invoke(IPC_CHANNELS.railPopoverClose, reason),
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.railPopoverGetState),
    onState: (listener: (state: RailPopoverState | null) => void) => {
      const handler = (_event: unknown, state: RailPopoverState | null): void => listener(state);
      ipcRenderer.on(IPC_CHANNELS.railPopoverState, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.railPopoverState, handler);
    },
    reportHeight: (height: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.railPopoverReportHeight, height),
    select: (selection: RailPopoverSelection) =>
      ipcRenderer.invoke(IPC_CHANNELS.railPopoverSelect, selection),
    onSelected: (listener: (selection: RailPopoverSelection) => void) => {
      const handler = (_event: unknown, selection: RailPopoverSelection): void =>
        listener(selection);
      ipcRenderer.on(IPC_CHANNELS.railPopoverSelected, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.railPopoverSelected, handler);
    },
    onClosed: (listener: (reason: RailPopoverCloseReason) => void) => {
      const handler = (_event: unknown, reason: RailPopoverCloseReason): void => listener(reason);
      ipcRenderer.on(IPC_CHANNELS.railPopoverClosed, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.railPopoverClosed, handler);
    },
    openSoundSettings: () => ipcRenderer.invoke(IPC_CHANNELS.railPopoverOpenSoundSettings),
  },
  checklist: {
    get: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.checklistGet, sessionId),
    toggle: (sessionId: string, itemId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.checklistToggle, sessionId, itemId),
    add: (sessionId: string, text: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.checklistAdd, sessionId, text),
    onChanged: (listener: (snapshot: SessionChecklistSnapshot) => void) => {
      const handler = (_event: unknown, snapshot: SessionChecklistSnapshot): void =>
        listener(snapshot);
      ipcRenderer.on(IPC_CHANNELS.checklistChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.checklistChanged, handler);
    },
  },
  llmModels: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.llmModelsList) as Promise<LlmModelState[]>,
    available: () => ipcRenderer.invoke(IPC_CHANNELS.llmModelsAvailable) as Promise<boolean>,
    download: (modelId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.llmModelsDownload, modelId) as Promise<DownloadOutcome>,
    cancel: (modelId: string) => ipcRenderer.invoke(IPC_CHANNELS.llmModelsCancel, modelId),
    onProgress: (listener: (progress: DownloadProgress) => void) => {
      const handler = (_event: unknown, progress: DownloadProgress): void => listener(progress);
      ipcRenderer.on(IPC_CHANNELS.llmModelsProgressChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.llmModelsProgressChanged, handler);
    },
  },
  log: {
    // Fire-and-forget on purpose: `send`, never `invoke` — a renderer must
    // never await a log.
    record: (input: {
      level: LogLevel;
      event: string;
      fields?: LogFields;
      err?: LogRecord["err"];
    }) => ipcRenderer.send(IPC_CHANNELS.logRecord, input),
  },
  callAudio: {
    beginPart: (input: CallAudioBeginPartInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.callAudioBeginPart, input),
    write: (input: CallAudioWriteInput) => ipcRenderer.invoke(IPC_CHANNELS.callAudioWrite, input),
    endPart: (input: CallAudioEndPartInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.callAudioEndPart, input),
    getManifest: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.callAudioGetManifest, sessionId),
    read: (input: CallAudioReadInput) => ipcRenderer.invoke(IPC_CHANNELS.callAudioRead, input),
    delete: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.callAudioDelete, sessionId),
    saveExport: (input: SaveExportInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.callAudioSaveExport, input),
    onChanged: (listener: (sessionId: string) => void) => {
      const handler = (_event: unknown, sessionId: string): void => listener(sessionId);
      ipcRenderer.on(IPC_CHANNELS.callAudioChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.callAudioChanged, handler);
    },
  },
  sessionReview: {
    get: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.sessionReviewGet, sessionId),
    patch: (input: SessionReviewPatch) =>
      ipcRenderer.invoke(IPC_CHANNELS.sessionReviewPatch, input),
  },
  sessionSpeakers: {
    get: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.sessionSpeakersGet, sessionId),
    patch: (input: SessionSpeakersPatch) =>
      ipcRenderer.invoke(IPC_CHANNELS.sessionSpeakersPatch, input),
    suggestions: (request: SpeakerSuggestionsRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.sessionSpeakerSuggestions, request),
    onChanged: (listener: (sessionId: string) => void) => {
      const handler = (_event: unknown, sessionId: string): void => listener(sessionId);
      ipcRenderer.on(IPC_CHANNELS.sessionSpeakersChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.sessionSpeakersChanged, handler);
    },
  },
  diarization: {
    modelStatus: () =>
      ipcRenderer.invoke(IPC_CHANNELS.diarizationModelStatus) as Promise<DiarizationModelState>,
    downloadModel: () =>
      ipcRenderer.invoke(IPC_CHANNELS.diarizationModelDownload) as Promise<DownloadOutcome>,
    cancelModelDownload: () => ipcRenderer.invoke(IPC_CHANNELS.diarizationModelCancel),
    onModelProgress: (listener: (progress: DownloadProgress) => void) => {
      const handler = (_event: unknown, progress: DownloadProgress): void => listener(progress);
      ipcRenderer.on(IPC_CHANNELS.diarizationModelProgressChanged, handler);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.diarizationModelProgressChanged, handler);
    },
    redetect: (request: DiarizationRedetectRequest) =>
      ipcRenderer.invoke(IPC_CHANNELS.diarizationRedetect, request),
  },
  callRecap: {
    get: (sessionId: string, version?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.callRecapGet, sessionId, version),
    listVersions: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.callRecapListVersions, sessionId),
    regenerate: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.callRecapRegenerate, sessionId),
    ensure: (sessionIds?: string[]) => ipcRenderer.invoke(IPC_CHANNELS.callRecapEnsure, sessionIds),
    onStarted: (listener: (sessionId: string) => void) => {
      const handler = (_event: unknown, sessionId: string): void => listener(sessionId);
      ipcRenderer.on(IPC_CHANNELS.callRecapStarted, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.callRecapStarted, handler);
    },
    onFinished: (listener: (payload: CallRecapFinishedPayload) => void) => {
      const handler = (_event: unknown, payload: CallRecapFinishedPayload): void =>
        listener(payload);
      ipcRenderer.on(IPC_CHANNELS.callRecapFinished, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.callRecapFinished, handler);
    },
  },
  sync: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.syncGetStatus),
    setEnabled: (enabled: boolean) => ipcRenderer.invoke(IPC_CHANNELS.syncSetEnabled, enabled),
    syncNow: () => ipcRenderer.invoke(IPC_CHANNELS.syncNow),
    resolveConflict: (conflictId: string, choice: SyncConflictChoice) =>
      ipcRenderer.invoke(IPC_CHANNELS.syncResolveConflict, conflictId, choice),
    deleteRemote: () => ipcRenderer.invoke(IPC_CHANNELS.syncDeleteRemote),
    onChanged: (listener: (status: SyncStatusDto) => void) => {
      const handler = (_event: unknown, status: SyncStatusDto): void => listener(status);
      ipcRenderer.on(IPC_CHANNELS.syncChanged, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.syncChanged, handler);
    },
  },
};

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld("electron", electronAPI);
    contextBridge.exposeInMainWorld("api", api);
  } catch (error) {
    console.error(error);
  }
} else {
  // Only reachable if contextIsolation is turned off, which this app does not do.
  // @ts-expect-error -- declared in index.d.ts, assigned here for the fallback path
  window.electron = electronAPI;
  // @ts-expect-error -- declared in index.d.ts, assigned here for the fallback path
  window.api = api;
}
