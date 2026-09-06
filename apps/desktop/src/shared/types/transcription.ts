import type { CaptureChannel } from "./capture";

export const TRANSCRIPTION_ENGINE_STATUSES = ["stopped", "preparing", "ready", "error"] as const;
export type TranscriptionEngineStatus = (typeof TRANSCRIPTION_ENGINE_STATUSES)[number];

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
}

/** Frozen at Ask activation in the renderer (spec §7): the last VAD frame index received per channel, and the wall clock at that instant. */
export interface CaptureCutoff {
  atEpochMs: number;
  lastFrameIndexByChannel: Record<CaptureChannel, number | null>;
}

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
