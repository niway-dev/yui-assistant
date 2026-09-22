/**
 * Session lifecycle and the post-session digest loop (`docs/execution-plan.md`
 * Phase 9; D17, D24, D26). Like `thread.ts` does for `SessionEvent`, this file
 * does not define its own DTO layer for the session/digest shapes — they are
 * already exactly what crosses the IPC boundary: plain, JSON-serializable
 * data with no revision/conflict concerns of their own.
 */
export type {
  DigestStatus,
  SessionDigestState,
  SessionSummary,
} from "@invisible-assistant/overlay-core/session-store";
export type { DigestRunOutcome } from "@invisible-assistant/overlay-core/digest";

import type { DigestRunOutcome } from "@invisible-assistant/overlay-core/digest";
import { isAudioMode, type AudioMode } from "./capture";
import {
  isReasoningMode,
  isTranscriptionMode,
  type ReasoningMode,
  type TranscriptionMode,
} from "./ai";

/** This session's own copy of the capture and engine choices (spec "Per-session settings versus defaults"). Seeded from `AppSettings` on Home, never written back. */
export interface SessionSettings {
  audioMode: AudioMode;
  captureDisplayId: string | null;
  transcriptionMode: TranscriptionMode;
  reasoningMode: ReasoningMode;
  /** The local language model this session answers with when `reasoningMode` is local. Absent in sessions stored before it existed; the Settings default applies then. */
  localReasoningModelId?: string;
}

export function isSessionSettings(value: unknown): value is SessionSettings {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isAudioMode(v["audioMode"]) &&
    (v["captureDisplayId"] === null || typeof v["captureDisplayId"] === "string") &&
    isTranscriptionMode(v["transcriptionMode"]) &&
    isReasoningMode(v["reasoningMode"]) &&
    (v["localReasoningModelId"] === undefined || typeof v["localReasoningModelId"] === "string")
  );
}

export interface CurrentSession {
  sessionId: string;
  profileSlug: string;
  /** Epoch ms; the widget's timer counts from here. */
  startedAt: number;
  settings: SessionSettings;
}

/** main -> renderer, broadcast on `session:digest-finished` — see `session.ipc.ts`. */
export interface SessionDigestFinishedPayload {
  sessionId: string;
  outcome: DigestRunOutcome;
}
