/**
 * Call audio: recording a call's two voices and replaying them in History
 * (spec `docs/specs/2026-10-24-call-audio-replay-and-recaps.md`, plan
 * `docs/plans/2026-10-24-call-audio-replay.md`).
 *
 * This file is the contract every side of the feature builds against: the
 * recorder in the rail window, the store and IPC in main, the replay engine
 * and the Call replay page in the main window, and the settings that decide
 * whether a call saves audio at all. Change it deliberately; the plan names
 * who owns each consumer.
 *
 * ## Timeline
 *
 * Every time in this feature is `sessionMs`: milliseconds since the session's
 * `startedAt` (`CurrentSession.startedAt`, `SessionSummary.startedAt`; epoch
 * ms). A speech event's `t` is epoch ms, so `segment.startMs = t - startedAt`.
 * The recorder stamps each audio frame on the same clock the capture engine
 * uses for speech onsets (`clockOriginMs + frameIndex * 20`, see
 * `capture-engine.ts`), minus `startedAt`, so a click on a segment lands on
 * the audio with no later correction.
 *
 * ## On disk (inside the existing session folder; there is no database)
 *
 * ```
 * userData/sessions/<sessionId>/audio/
 *   manifest.json        CallAudioManifest (below)
 *   part-1/audio.mka     Matroska, Opus mono: track 0 = me (mic), track 1 = them (system)
 *   part-1/peaks.bin     Int8 peaks, PEAKS_PER_SECOND per track, interleaved by track
 * ```
 *
 * `peaks.bin` byte `i * trackCount + trackIndex` is the peak of track
 * `trackIndex` over the 20 ms window starting at `i * (1000 / PEAKS_PER_SECOND)`
 * ms, 0..127. Both tracks run from `sessionMs = 0`: a track that started late
 * or paused is padded with silence (and zero peaks), and the pause is listed
 * in `gaps`, so the two tracks and the transcript share one origin.
 */

import type { SessionSettings } from "./session";

/** Which voice a track carries. Order fixed: `me` is track 0, `them` is track 1. */
export const CALL_AUDIO_TRACKS = ["me", "them"] as const;
export type CallAudioTrack = (typeof CALL_AUDIO_TRACKS)[number];

export function isCallAudioTrack(value: unknown): value is CallAudioTrack {
  return typeof value === "string" && (CALL_AUDIO_TRACKS as readonly string[]).includes(value);
}

/** Track index inside `audio.mka` and `peaks.bin`. */
export function callAudioTrackIndex(track: CallAudioTrack): 0 | 1 {
  return track === "me" ? 0 : 1;
}

/**
 * Where `track` sits in one part's `audio.mka` and `peaks.bin`: its index in
 * `part.tracks`, which lists `me` before `them`. `-1` when the part did not
 * record that track (a microphone-only or call-only session records one).
 * Equals `callAudioTrackIndex` whenever both tracks were recorded.
 */
export function callAudioTrackPosition(
  part: Pick<CallAudioPart, "tracks">,
  track: CallAudioTrack,
): number {
  return part.tracks.findIndex((info) => info.track === track);
}

/** Peaks per second and per track in `peaks.bin`: one per 20 ms capture frame. */
export const PEAKS_PER_SECOND = 50;

/** The recorder's encoder settings (spec "Parámetros de codificación"). */
export const CALL_AUDIO_CODEC = "opus" as const;
export const CALL_AUDIO_BITRATES = [24_000, 32_000, 48_000] as const;
export type CallAudioBitrate = (typeof CALL_AUDIO_BITRATES)[number];
export const DEFAULT_CALL_AUDIO_BITRATE: CallAudioBitrate = 32_000;
/** Opus frame the recorder encodes; also the seek granularity. */
export const CALL_AUDIO_FRAME_MS = 20;
/** A hole between two consecutive frames of one track longer than this is filled with silence. */
export const CALL_AUDIO_GAP_FILL_THRESHOLD_MS = 40;
/** The recorder drops audio (and records a `dropout` gap) when its queue runs this far behind. */
export const CALL_AUDIO_MAX_QUEUE_MS = 5_000;

/** The files of one part, relative to `sessions/<id>/`. */
export const CALL_AUDIO_DIR_NAME = "audio";
export const CALL_AUDIO_MANIFEST_FILENAME = "manifest.json";
export const CALL_AUDIO_FILENAME = "audio.mka";
export const CALL_AUDIO_PEAKS_FILENAME = "peaks.bin";

export function callAudioPartDirName(partIndex: number): string {
  return `part-${partIndex + 1}`;
}

/** What one track in the file was recorded from. */
export interface CallAudioTrackInfo {
  track: CallAudioTrack;
  /** Which input it came from. */
  source: "mic" | "system";
  /** A human label for the lane subtitle ("MacBook Pro Mic", "Call audio"); `null` when unknown. */
  device: string | null;
}

/** Why a span of a track is silence that was not silence in the room. */
export const CALL_AUDIO_GAP_REASONS = ["paused", "dropout", "not-captured"] as const;
export type CallAudioGapReason = (typeof CALL_AUDIO_GAP_REASONS)[number];

export interface CallAudioGap {
  /** `null` = both tracks. */
  track: CallAudioTrack | null;
  startMs: number;
  endMs: number;
  reason: CallAudioGapReason;
}

export interface CallAudioPart {
  /** 0-based; phase 1 writes exactly one part. */
  index: number;
  /** Epoch ms when this part's recording began. */
  startedAt: number;
  /** Length of the audio timeline for this part, `sessionMs`. `null` while recording. */
  durationMs: number | null;
  tracks: CallAudioTrackInfo[];
  gaps: CallAudioGap[];
  /** Sum of both files' bytes, for "Delete audio (29 MB)". `null` while recording. */
  bytes: number | null;
  /** Size of `audio.mka`, the replay source's `size()`. `null` while recording. */
  audioBytes: number | null;
  /** Size of `peaks.bin`. `null` while recording. */
  peaksBytes: number | null;
}

/** `recording` while the rail writes; `complete` after End; `deleted` keeps the record that audio existed and was removed. */
export const CALL_AUDIO_STATUSES = ["recording", "complete", "deleted"] as const;
export type CallAudioStatus = (typeof CALL_AUDIO_STATUSES)[number];

export const CALL_AUDIO_DELETE_REASONS = ["user", "retention"] as const;
export type CallAudioDeleteReason = (typeof CALL_AUDIO_DELETE_REASONS)[number];

/** `sessions/<id>/audio/manifest.json`. Absent file = the call never saved audio. */
export interface CallAudioManifest {
  version: 1;
  status: CallAudioStatus;
  codec: typeof CALL_AUDIO_CODEC;
  sampleRate: number;
  bitrate: CallAudioBitrate;
  peaksPerSecond: typeof PEAKS_PER_SECOND;
  parts: CallAudioPart[];
  /** Set when `status === "deleted"`. */
  deletedAt?: number;
  deleteReason?: CallAudioDeleteReason;
}

/**
 * `true` when there is audio to play right now: any finished part. A resumed
 * call keeps its earlier parts playable while the next one records.
 */
export function callAudioAvailable(manifest: CallAudioManifest | null): boolean {
  return (
    manifest !== null &&
    manifest.status !== "deleted" &&
    manifest.parts.some((part) => part.durationMs !== null && part.tracks.length > 0)
  );
}

// ---------------------------------------------------------------- recording IPC payloads

export interface CallAudioBeginPartInput {
  sessionId: string;
  /** Epoch ms the part's timeline starts at: the session's `startedAt` for part 0, the part's own start after a resume. */
  startedAt: number;
  /**
   * The call's part this audio belongs to (`CurrentSession.partIndex`, ADR-0083),
   * so `part-<n+1>/` lines up with the call's own parts. Absent = the next free index.
   */
  partIndex?: number;
  sampleRate: number;
  bitrate: CallAudioBitrate;
  tracks: CallAudioTrackInfo[];
}

export interface CallAudioBeginPartResult {
  partIndex: number;
}

/** Which of the part's two files a write goes to. */
export const CALL_AUDIO_FILES = ["audio", "peaks"] as const;
export type CallAudioFile = (typeof CALL_AUDIO_FILES)[number];

export interface CallAudioWriteInput {
  sessionId: string;
  partIndex: number;
  file: CallAudioFile;
  /** Absolute byte position, or `null` to append. A muxer that patches headers writes with a position. */
  position: number | null;
  bytes: Uint8Array;
}

export interface CallAudioEndPartInput {
  sessionId: string;
  partIndex: number;
  durationMs: number;
  gaps: CallAudioGap[];
}

export interface CallAudioReadInput {
  sessionId: string;
  partIndex: number;
  file: CallAudioFile;
  offset: number;
  length: number;
}

/** Export kinds the replay's Export menu offers (design "Export ▾"). */
export const CALL_AUDIO_EXPORT_KINDS = ["audio-mixed", "audio-tracks", "transcript"] as const;
export type CallAudioExportKind = (typeof CALL_AUDIO_EXPORT_KINDS)[number];

/** A file the renderer produced and wants saved where the person picks. */
export interface SaveExportInput {
  sessionId: string;
  kind: CallAudioExportKind;
  /** Suggested file name with extension, e.g. `acme-renewal.srt`. */
  suggestedName: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface SaveExportResult {
  /** `null` when the person cancelled or main refused. */
  savedTo: string | null;
  /**
   * `"session-active"`: a call is running, so main did not open the native save
   * dialog (an OS window outside content protection would show in a screen share, ADR-0073).
   */
  refused?: "session-active";
}

// ---------------------------------------------------------------- transcript review (design: Mark as wrong, Edit text)

/**
 * `sessions/<id>/review.json`: a person's corrections to a stored transcript.
 * Keyed by `speechSegmentKey`. `events.jsonl` is never rewritten; the
 * original text stays and the replay shows it in an in-DOM tooltip.
 */
export interface SessionReview {
  version: 1;
  flagged: Record<string, true>;
  edits: Record<string, string>;
}

export function emptySessionReview(): SessionReview {
  return { version: 1, flagged: {}, edits: {} };
}

/** A speech event has no id; its onset and speaker identify it within one session. */
export function speechSegmentKey(event: { t: number; speaker: "me" | "them" }): string {
  return `${event.t}:${event.speaker}`;
}

/**
 * Review flags a segment whose stored `confidence` (0..1, `exp` of the
 * engine's mean token log probability) is below this. Segments with no
 * stored confidence (older calls) fall back to the text heuristic in
 * `replay-transcript.ts`. Spec open point N1.
 */
export const REVIEW_CONFIDENCE_THRESHOLD = 0.6;

export interface SessionReviewPatch {
  sessionId: string;
  key: string;
  flagged?: boolean;
  /** `null` clears the edit and restores the original text. */
  editedText?: string | null;
}

// ---------------------------------------------------------------- settings

/** How long saved audio stays before the retention job removes it. `null` = until deleted by hand. */
export const CALL_AUDIO_RETENTION_DAYS = [30, 90, null] as const;
export type CallAudioRetentionDays = (typeof CALL_AUDIO_RETENTION_DAYS)[number];
export const DEFAULT_CALL_AUDIO_RETENTION_DAYS: CallAudioRetentionDays = 30;

export function isCallAudioRetentionDays(value: unknown): value is CallAudioRetentionDays {
  return value === null || value === 30 || value === 90;
}

/** A profile's say on saving audio: follow the global switch, always, or never (never wins). */
export const PROFILE_AUDIO_SAVING = ["default", "always", "never"] as const;
export type ProfileAudioSaving = (typeof PROFILE_AUDIO_SAVING)[number];

export function isProfileAudioSaving(value: unknown): value is ProfileAudioSaving {
  return typeof value === "string" && (PROFILE_AUDIO_SAVING as readonly string[]).includes(value);
}

/** What a new session freezes as `SessionSettings.saveCallAudio`. */
export function resolveSaveCallAudio(
  globalSaveCallAudio: boolean,
  profileAudioSaving: ProfileAudioSaving | undefined,
): boolean {
  switch (profileAudioSaving) {
    case "always":
      return true;
    case "never":
      return false;
    default:
      return globalSaveCallAudio;
  }
}

/** Whether a running session should be recording: its own frozen setting, never the live global. */
export function sessionSavesCallAudio(settings: SessionSettings): boolean {
  return settings.saveCallAudio === true;
}

// ---------------------------------------------------------------- replay engine (renderer)

/** Playback speeds the transport offers. Phase 1 changes pitch (`playbackRate`). */
export const REPLAY_RATES = [1, 1.5, 2] as const;
export type ReplayRate = (typeof REPLAY_RATES)[number];

export const REPLAY_ENGINE_STATES = [
  "idle",
  "loading",
  "ready",
  "playing",
  "paused",
  "ended",
  "error",
] as const;
export type ReplayEngineState = (typeof REPLAY_ENGINE_STATES)[number];

export interface ReplayEngineSnapshot {
  state: ReplayEngineState;
  /** `sessionMs` of the playhead; read from the audio clock, not from a timer. */
  positionMs: number;
  durationMs: number;
  rate: ReplayRate;
  /** Per-track mixer state. A track that is not in the file is absent. */
  tracks: Partial<Record<CallAudioTrack, { gain: number; muted: boolean }>>;
  solo: CallAudioTrack | null;
  /** When `[start, end]` is set, reaching `end` seeks back to `start` (Play this segment). */
  loop: [number, number] | null;
  error: string | null;
}

/** Bytes of one part's file, read on demand so a 4 h call never sits in memory. */
export interface ReplayAudioSource {
  size(): Promise<number>;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/**
 * The Call replay page is a client of this interface and nothing else: it
 * reads `snapshot()` each animation frame and sends commands. The real
 * engine decodes both tracks against one `AudioContext`; the mock the UI
 * tests use is a timer. Both live in `features/replay/engine/`.
 */
export interface ReplayEngine {
  snapshot(): ReplayEngineSnapshot;
  subscribe(listener: (snapshot: ReplayEngineSnapshot) => void): () => void;
  /** Opens the file, reads headers, decodes the first block. Resolves when `play()` can start within 50 ms. */
  load(): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  /** Clamped to `[0, durationMs]`. Keeps playing if it was playing. */
  seek(positionMs: number): Promise<void>;
  setRate(rate: ReplayRate): void;
  setGain(track: CallAudioTrack, gain: number): void;
  setMuted(track: CallAudioTrack, muted: boolean): void;
  setSolo(track: CallAudioTrack | null): void;
  setLoop(range: [number, number] | null): void;
  dispose(): void;
}
