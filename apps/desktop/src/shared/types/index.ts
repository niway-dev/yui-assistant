export { IPC_CHANNELS } from "./ipc";
export { usesGhostGlass } from "./capture-visibility";
export type { CaptureVisibilityStatus } from "./capture-visibility";
export {
  CHECKLIST_ITEM_SOURCES,
  CHECKLIST_MAX_ITEMS,
  CHECKLIST_TEXT_MAX_LENGTH,
  isChecklistItem,
  isChecklistItemId,
  isChecklistSessionId,
  isSessionChecklistSnapshot,
  normalizeChecklistText,
} from "./checklist";
export type { ChecklistItem, ChecklistItemSource, SessionChecklistSnapshot } from "./checklist";
export type { GeminiKeyVerification } from "./credentials";
export type { IpcChannel } from "./ipc";
export {
  CURRENT_SETUP_VERSION,
  THEME_PREFERENCES,
  isSetupVersion,
  isThemePreference,
} from "./settings";
export type { AppSettings, ThemePreference } from "./settings";
export {
  pickAllowedSettingsFields,
  SETTINGS_PATCH_FIELDS,
  validateSettingsPatch,
} from "./settings-validation";
export { PLATFORMS, isPlatform, platformFromNodePlatform } from "./platform";
export type { Platform } from "./platform";
export {
  RETIRED_DEFAULT_SHORTCUTS,
  SHORTCUT_ACTIONS,
  SHORTCUT_DEFINITIONS,
  isShortcutAction,
} from "./shortcuts";
export type { ShortcutAction, ShortcutDefinition, ShortcutSettings } from "./shortcuts";
export {
  isAliasDeviceId,
  AUDIO_MODES,
  CAPTURE_CHANNELS,
  CAPTURE_CHANNEL_STATES,
  PERMISSION_KINDS,
  PERMISSION_STATES,
  SYSTEM_AUDIO_STRATEGIES,
  audioModeWantsChannel,
  isAudioMode,
  isPermissionKind,
} from "./capture";
export type {
  AudioMode,
  CaptureChannel,
  CaptureChannelState,
  CaptureDisplayOption,
  CaptureState,
  PermissionKind,
  PermissionState,
  PermissionStatus,
  SystemAudioStrategy,
} from "./capture";
export type { DesktopApi } from "./electron-api";
export type { SyncConflictChoice, SyncConflictDto, SyncStatusDto } from "./sync";
export {
  CALL_AUDIO_BITRATES,
  CALL_AUDIO_CODEC,
  CALL_AUDIO_DELETE_REASONS,
  CALL_AUDIO_DIR_NAME,
  CALL_AUDIO_EXPORT_KINDS,
  CALL_AUDIO_FILENAME,
  CALL_AUDIO_FILES,
  CALL_AUDIO_FRAME_MS,
  CALL_AUDIO_GAP_FILL_THRESHOLD_MS,
  CALL_AUDIO_GAP_REASONS,
  CALL_AUDIO_MANIFEST_FILENAME,
  CALL_AUDIO_MAX_QUEUE_MS,
  CALL_AUDIO_PEAKS_FILENAME,
  CALL_AUDIO_RETENTION_DAYS,
  CALL_AUDIO_STATUSES,
  CALL_AUDIO_TRACKS,
  DEFAULT_CALL_AUDIO_BITRATE,
  DEFAULT_CALL_AUDIO_RETENTION_DAYS,
  PEAKS_PER_SECOND,
  PROFILE_AUDIO_SAVING,
  REPLAY_ENGINE_STATES,
  REPLAY_RATES,
  callAudioAvailable,
  callAudioPartDirName,
  callAudioTrackPosition,
  callAudioTrackIndex,
  emptySessionReview,
  isCallAudioRetentionDays,
  isCallAudioTrack,
  isProfileAudioSaving,
  resolveSaveCallAudio,
  sessionSavesCallAudio,
  speechSegmentKey,
} from "./call-audio";
export type {
  CallAudioBeginPartInput,
  CallAudioBeginPartResult,
  CallAudioBitrate,
  CallAudioDeleteReason,
  CallAudioEndPartInput,
  CallAudioExportKind,
  CallAudioFile,
  CallAudioGap,
  CallAudioGapReason,
  CallAudioManifest,
  CallAudioPart,
  CallAudioReadInput,
  CallAudioRetentionDays,
  CallAudioStatus,
  CallAudioTrack,
  CallAudioTrackInfo,
  CallAudioWriteInput,
  ProfileAudioSaving,
  ReplayAudioSource,
  ReplayEngine,
  ReplayEngineSnapshot,
  ReplayEngineState,
  ReplayRate,
  SaveExportInput,
  SaveExportResult,
  SessionReview,
  SessionReviewPatch,
} from "./call-audio";
export {
  AUTO_CLOSE_PART_MS,
  AUTO_CLOSE_SLEEP_MS,
  CONTINUE_MANUAL_WINDOW_MS,
  CONTINUE_REFUSALS,
  CONTINUE_SUGGEST_WINDOW_MS,
  MAX_CALL_AUDIO_MS,
  MAX_PARTS,
  callAudioMs,
  callDurationMs,
  canContinue,
  canSuggestContinue,
  continueRefusal,
  partAt,
  sessionParts,
} from "./call-parts";
export type {
  ContinuableCall,
  ContinueRefusal,
  ContinueSessionResult,
  PartEndReason,
  SessionPart,
} from "./call-parts";
export { evidenceSegmentKey, isUnstructuredRecapBody, onsetOfKey } from "./call-recap";
export type {
  CallRecapEngine,
  CallRecapEnsureResult,
  CallRecapFile,
  CallRecapFinishedPayload,
  CallRecapRegenerateResult,
  CallRecapRunOutcome,
  CallRecapState,
  CallRecapStatus,
  CallRecapView,
  RecapActionItem,
  RecapBody,
  RecapChecklistEntry,
  RecapChecklistStatus,
  RecapDecision,
  RecapOpenItem,
  RecapOwner,
  RecapQuestion,
  UnstructuredRecapBody,
} from "./call-recap";
export type { UpdateStatus } from "./updates";
export type {
  AccountEntitlements,
  AccountPlan,
  AccountSignInFailure,
  AccountSnapshot,
  AccountState,
  AccountUser,
  AccountWebTarget,
  CloudEntitlement,
} from "./account";
export { FREE_SESSIONS_REFUSAL_MESSAGES } from "./free-sessions";
export type {
  AccountTrial,
  FreeSessionsCount,
  FreeSessionsNext,
  FreeSessionsRefusal,
  FreeSessionsView,
  TrialEnforcement,
} from "./free-sessions";
export type { MeetingDto } from "./meetings";
export type {
  DeleteScriptInput,
  SaveScriptInput,
  ScriptDto,
  ScriptOperationErrorKind,
  ScriptOperationResult,
} from "./scripts";
export { SCRIPT_OPERATION_ERROR_KINDS } from "./scripts";
export {
  DEFAULT_PROFILE_ICON,
  isProfileIcon,
  PROFILE_ICONS,
  PROFILE_OPERATION_ERROR_KINDS,
  profileIconFor,
  QUICK_CALL_NAME,
  QUICK_CALL_SLUG,
} from "./profiles";
export type {
  CreateProfileInput,
  DeleteProfileInput,
  DeleteProfileNoteInput,
  ProfileChecklistDto,
  ProfileDocumentDto,
  ProfileEditorSnapshotDto,
  ProfileIcon,
  ProfileNoteDto,
  ProfileOperationError,
  ProfileOperationErrorKind,
  ProfileOperationResult,
  ProfileSummaryDto,
  UpdateProfileChecklistInput,
  UpdateProfileDocumentInput,
  UpdateProfileNoteInput,
} from "./profiles";
export type { SessionEvent } from "./thread";
export { isRunnable } from "../models/catalog";
export {
  languageCoverage,
  optionSpeaks,
  parseTranscriptionValue,
  TRANSCRIPTION_OPTIONS,
  transcriptionOptionFor,
  transcriptionOptionsByAvailability,
} from "../models/transcription-options";
export type { LanguageCoverage, TranscriptionOption } from "../models/transcription-options";
export type { ModelEntry, ModelInputKind, ModelTier } from "../models/catalog";
export {
  DEFAULT_LLM_MODEL_ID,
  fitsMachineMemory,
  LLM_CATALOG,
  llmCatalogEntry,
  llmModelDownloadUrl,
  suggestedLlmModelId,
} from "../models/llm-catalog";
export type { LlmCatalog } from "../models/llm-catalog";
export {
  PARAKEET_CATALOG,
  parakeetFileDownloadUrl,
  parakeetTotalBytes,
} from "../models/parakeet-catalog";
export type { ParakeetCatalog, ParakeetFile } from "../models/parakeet-catalog";
export type { DiskSpaceCheck, DownloadOutcome, DownloadProgress, LlmModelState } from "./models";
export {
  DEFAULT_ANTHROPIC_MODEL_ID,
  DEFAULT_OPENAI_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_REASONING_MODE,
  DEFAULT_TRANSCRIPTION_MODE,
  isReasoningMode,
  isTranscriptionMode,
  migrateTranscriptionMode,
  REASONING_MODES,
  IMPLEMENTED_TRANSCRIPTION_MODES,
  isImplementedTranscriptionMode,
  TRANSCRIPTION_LANGUAGE,
  TRANSCRIPTION_MODES,
} from "./ai";
export type { ReasoningMode, TranscriptionLanguage, TranscriptionMode } from "./ai";
export { ASK_ACTIONS } from "./ask";
export type {
  AskAction,
  AskCutoffReply,
  AskCutoffRequest,
  AskMode,
  AskRequest,
  AskStartResult,
  AskStreamEvent,
  ProviderStreamEvent,
} from "./ask";
export {
  SESSION_KINDS,
  isSessionKind,
  sessionKindOf,
} from "@invisible-assistant/overlay-core/session-kind";
export type { SessionKind } from "@invisible-assistant/overlay-core/session-kind";
export {
  digestAwaitsRetry,
  isSessionSettings,
  readSessionSettings,
  recordableSessionSettings,
  sessionAnswers,
} from "./session";
export type {
  CurrentSession,
  DigestActionRefusal,
  DigestRunOutcome,
  DigestStatus,
  RedigestFailedResult,
  RefusedSession,
  SessionDigestFinishedPayload,
  SessionDigestState,
  SessionSettings,
  SessionSummary,
} from "./session";
export {
  WIDGET_STATES,
  RAIL_SIDES,
  PANEL_TABS,
  SESSION_ENDED_CARD_MS,
  isSessionWindowLayout,
  isRailSide,
  isPanelTab,
} from "./session-window";
export type { SessionWindowLayout, WidgetState, RailSide, PanelTab } from "./session-window";
export {
  isRailPopoverAnchor,
  isRailPopoverCloseReason,
  isRailPopoverContent,
  isRailPopoverMenu,
  isRailPopoverSelection,
  RAIL_POPOVER_CLOSE_REASONS,
  RAIL_POPOVER_MENUS,
} from "./rail-popover";
export type {
  RailPopoverAnchor,
  RailPopoverCloseReason,
  RailPopoverContent,
  RailPopoverDisplayContent,
  RailPopoverDisplayItem,
  RailPopoverDisplayState,
  RailPopoverMenu,
  RailPopoverMicContent,
  RailPopoverMicDevice,
  RailPopoverOpenRequest,
  RailPopoverSelection,
  RailPopoverState,
} from "./rail-popover";
export { APP_SURFACES, resolveSurface } from "./surface";
export type { AppSurface } from "./surface";
export { LOG_LEVELS, isLogLevel, isLogRecordInput } from "./log";
export type { LogFields, LogLevel, LogRecord } from "./log";
export {
  CAPTURE_GAP_REASONS,
  SEGMENT_END_REASONS,
  SEGMENT_SAMPLE_RATE,
  TRANSCRIPTION_ENGINE_STATUSES,
  isCaptureCutoff,
  isSegmentEndReason,
} from "./transcription";
export type {
  CaptureCutoff,
  CaptureGap,
  CaptureStateReport,
  ChannelHealth,
  HealthAction,
  HealthReason,
  TranscriptionHealth,
  TranscriptionHealthState,
  CaptionPreview,
  FlushComplete,
  FlushRequest,
  LiveCaption,
  LiveCaptionUpdate,
  PowerEvent,
  ReplayFixture,
  SegmentEndReason,
  SubmitSegmentResult,
  SubmittedSegment,
  TranscriptionEngineOption,
  TranscriptionEngineState,
  TranscriptionEngineStatus,
  TranscriptionModelState,
} from "./transcription";
export type { AskPendingDecision } from "./ask";
export type { RecapGenerateRequest, RecapStartResult, RecapStreamEvent } from "./recap";
export { SPEAKER_NAME_MAX_LENGTH, applySpeakerPatch } from "./speakers";
export type {
  DiarizationModelState,
  DiarizationRedetectRequest,
  SessionSpeakersPatch,
  SessionSpeakersPatchBody,
  SpeakerSuggestionsRequest,
} from "./speakers";
export {
  canonicalVoiceId,
  emptySessionSpeakers,
  formatSpeakerPromptLabel,
  formatSpeakerTextLabel,
  resolveSegmentVoiceId,
  resolveSessionSpeakers,
  speechSpeakerKey,
  voiceChannel,
  voiceNumber,
} from "@invisible-assistant/overlay-core/speakers";
export type {
  DiarizationStatus,
  ResolveSegmentVoiceOptions,
  ResolvedSessionSpeakers,
  ResolvedVoice,
  SessionSpeakers,
  SpeakerLabelEntry,
  SpeakerTextCopy,
} from "@invisible-assistant/overlay-core/speakers";
export { isVoiceId } from "@invisible-assistant/overlay-core/session-context";
export type { Speaker, VoiceId } from "@invisible-assistant/overlay-core/session-context";
export {
  DIARIZATION_CATALOG,
  DIARIZATION_FILE_ROLES,
  assertDiarizationCatalog,
  diarizationFileByRole,
  diarizationTotalBytes,
} from "../models/diarization-catalog";
export type {
  DiarizationCatalog,
  DiarizationFile,
  DiarizationFileRole,
} from "../models/diarization-catalog";
export * from "./main-window-mode";
export * from "./answering";
