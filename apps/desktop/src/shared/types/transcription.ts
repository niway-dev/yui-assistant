import type { TranscriptionMode } from "@invisible-assistant/overlay-core/reasoning-selection";
import type { VoiceId } from "@invisible-assistant/overlay-core/session-context";
import { CAPTURE_CHANNELS, type CaptureChannel } from "./capture";
import type { DiskSpaceCheck, DownloadProgress } from "./models";
import type {
  ChannelHealth,
  TranscriptionHealth,
} from "@invisible-assistant/overlay-core/transcription-health";

export type {
  ChannelHealth,
  HealthAction,
  HealthReason,
  TranscriptionHealth,
  TranscriptionHealthState,
} from "@invisible-assistant/overlay-core/transcription-health";

export const TRANSCRIPTION_ENGINE_STATUSES = ["stopped", "preparing", "ready", "error"] as const;
export type TranscriptionEngineStatus = (typeof TRANSCRIPTION_ENGINE_STATUSES)[number];

/** One local engine's installed state, for Home's engine control (ADR-0017). */
export interface TranscriptionEngineOption {
  mode: TranscriptionMode;
  /** Every runtime and weight this engine needs is on disk. */
  installed: boolean;
  /** The engine's weights and their in-app download state. */
  model: TranscriptionModelState;
}

/**
 * The transcription checkpoint's download state — the same facts
 * `LlmModelState` carries for a language model, so both render through one
 * download panel.
 */
export interface TranscriptionModelState {
  /** The catalog id `download`/`cancel` take. */
  id: string;
  /** The whole checkpoint, every file summed. */
  bytes: number;
  /** Every file of the checkpoint is at the path the engine loads. */
  onDisk: boolean;
  /** The engine binary itself is present, independent of the weights. */
  engineReady: boolean;
  /** Present only while the checkpoint is downloading. */
  progress: DownloadProgress | null;
  /** `null` once the checkpoint is on disk: nothing left to check. */
  diskCheck: DiskSpaceCheck | null;
}

export const SEGMENT_END_REASONS = ["silence", "max-length", "flush"] as const;
export type SegmentEndReason = (typeof SEGMENT_END_REASONS)[number];

export const SEGMENT_SAMPLE_RATE = 16000 as const;

/** One closed VAD segment, renderer → main (spec §2). */
export interface SubmittedSegment {
  sessionId: string;
  engineRunId: string;
  channel: CaptureChannel;
  /** Monotonic within one run and channel. */
  sequence: number;
  /** Sample positions in the run's capture clock; end exclusive. */
  startSample: number;
  endSample: number;
  /** Epoch ms of the audio onset (pre-roll included). */
  startedAt: number;
  /** Epoch ms of the audio end (VAD-trimmed silence excluded). Not detection time. */
  closedAt: number;
  /** Epoch ms when the engine emitted the segment, after any silence-confirmation wait. */
  emittedAt: number;
  endReason: SegmentEndReason;
  sampleRate: typeof SEGMENT_SAMPLE_RATE;
  /** Little-endian 16-bit mono PCM. */
  pcm16: Uint8Array;
}

export interface SubmitSegmentResult {
  accepted: boolean;
  reason?: string;
}

/**
 * The segment a channel still has open, renderer → main, decoded for a
 * provisional caption. Never part of the transcript.
 */
export interface CaptionPreview {
  sessionId: string;
  engineRunId: string;
  channel: CaptureChannel;
  /** The sequence this channel's next {@link SubmittedSegment} will carry. */
  sequence: number;
  /** Epoch ms of the audio onset. */
  startedAt: number;
  /** Epoch ms of the last audio included (trailing silence excluded). */
  endedAt: number;
  /** Little-endian 16-bit mono PCM at {@link SEGMENT_SAMPLE_RATE}. */
  pcm16: Uint8Array;
}

/** The words so far of a sentence still being spoken, or still being transcribed. */
export interface LiveCaption {
  /** The sequence of the final that replaces it. */
  sequence: number;
  startedAt: number;
  text: string;
  /** Background read-only speaker attribution (ADR-0095); absent until matched. */
  voiceId?: VoiceId;
}

/** main → all windows: what a channel's provisional caption is now; `null` removes it. */
export interface LiveCaptionUpdate {
  sessionId: string;
  channel: CaptureChannel;
  caption: LiveCaption | null;
}

export interface TranscriptionEngineState {
  status: TranscriptionEngineStatus;
  engineRunId: string | null;
  modelId: string;
  detail: string | null;
  /** Accepted, not yet transcribed, excluding the one in flight. */
  queueDepth: number;
  inFlight: boolean;
  /** Reported by the capture owner; open audio is not in queueDepth. */
  speakingChannels: CaptureChannel[];
  droppedCount: number;
  /**
   * The one health state every surface reads (ADR-0035): derived in main from
   * this engine state and the capture owner's reports.
   */
  health: TranscriptionHealth;
}

/** Frozen at Ask activation in the renderer (spec §7): the last VAD frame index received per channel, and the wall clock at that instant. */
export interface CaptureCutoff {
  atEpochMs: number;
  lastFrameIndexByChannel: Record<CaptureChannel, number | null>;
}

/**
 * Re-validates a {@link CaptureCutoff} that arrived from a renderer. Lives
 * beside the type rather than inside one IPC module because two main-process
 * handlers receive one now — `ask:ask` from the composer's window and
 * `ask:cutoff-reply` from the capture owner's — and both have to accept
 * exactly the same shape.
 */
export function isCaptureCutoff(value: unknown): value is CaptureCutoff {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate["atEpochMs"] !== "number" || !Number.isFinite(candidate["atEpochMs"])) {
    return false;
  }
  const frames = candidate["lastFrameIndexByChannel"];
  if (typeof frames !== "object" || frames === null) return false;
  const map = frames as Record<string, unknown>;
  return CAPTURE_CHANNELS.every(
    (channel) =>
      map[channel] === null || (typeof map[channel] === "number" && Number.isInteger(map[channel])),
  );
}

/**
 * Sleep and wake, from main's `powerMonitor`, for the capture owner: on
 * `suspend` it closes what is open; on `resume` (sent a second after the OS
 * event, when Chromium creates audio streams again) it rebuilds its inputs.
 */
export type PowerEvent = "suspend" | "resume";

export interface FlushRequest {
  requestId: string;
  sessionId: string;
  engineRunId: string;
  /** `null` means "now, as received" — only for an Ask that did not originate in the capture owner. */
  cutoff: CaptureCutoff | null;
}

export interface FlushComplete {
  requestId: string;
  sessionId: string;
  engineRunId: string;
  /** Last submitted sequence per channel after the flush; `null` when that channel submitted nothing yet. */
  lastSequenceByChannel: Record<CaptureChannel, number | null>;
}

export interface CaptureStateReport {
  sessionId: string;
  engineRunId: string;
  speakingChannels: CaptureChannel[];
  captureErrors: Record<CaptureChannel, string | null>;
  /**
   * Whether capture is running for this run; `false` after Pause, or when a
   * start reached no input. Optional so an older sender still validates.
   */
  running?: boolean;
  /** Each channel as capture sees it (spec §4.3). Optional for the same reason. */
  channels?: Record<CaptureChannel, ChannelHealth>;
  /** Epoch ms of each channel's last frame, `null` before its first — where a lost input's gap begins. */
  lastFrameAt?: Record<CaptureChannel, number | null>;
  /**
   * Spans of a channel's audio that never arrived (ADR-0037): from the last
   * frame before an input died or the context stalled to the first frame
   * after. Main writes each as a transcript `gap`.
   */
  gaps?: CaptureGap[];
}

export const CAPTURE_GAP_REASONS = ["input-lost", "context-stalled"] as const;

export interface CaptureGap {
  channel: CaptureChannel;
  startMs: number;
  endMs: number;
  reason: (typeof CAPTURE_GAP_REASONS)[number];
}

/** Test/benchmark only: main hands the renderer decoded fixture audio to feed the VAD instead of a microphone (env-gated, see `replay-fixtures.ts`). */
export interface ReplayFixture {
  channel: CaptureChannel;
  sampleRate: typeof SEGMENT_SAMPLE_RATE;
  pcm16: Uint8Array;
}

export function isSegmentEndReason(value: unknown): value is SegmentEndReason {
  return typeof value === "string" && (SEGMENT_END_REASONS as readonly string[]).includes(value);
}
