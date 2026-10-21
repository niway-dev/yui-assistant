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
import type { SessionDigestState } from "@invisible-assistant/overlay-core/session-store";
import { isAudioMode, type AudioMode } from "./capture";
import { DEFAULT_LLM_MODEL_ID, llmCatalogEntry } from "../models/llm-catalog";
import {
  isAnswerPreferences,
  migrateAnswerPreferences,
  type AnswerPreferences,
} from "@invisible-assistant/domain/answering";
import {
  isReasoningMode,
  isTranscriptionMode,
  migrateTranscriptionMode,
  type TranscriptionMode,
} from "./ai";
import { isRetiredTranscriptionMode } from "@invisible-assistant/overlay-core/reasoning-selection";

/** This session's own copy of the capture and engine choices (spec "Per-session settings versus defaults"). Seeded from `AppSettings` on Home, never written back. */
export interface SessionSettings {
  audioMode: AudioMode;
  captureDisplayId: string | null;
  transcriptionMode: TranscriptionMode;
  /** Where this session's answers run and with which model (ADR-0069). */
  answers: AnswerPreferences;
  /**
   * Legacy, read only by `sessionAnswers` when a session stored before
   * `answers` existed lacks it. Never written by a new session.
   */
  reasoningMode?: unknown;
  /** Legacy, same as `reasoningMode`: the local model a pre-registry session answered with. */
  localReasoningModelId?: unknown;
  /**
   * Which Whisper catalog model this session transcribes with, when
   * `transcriptionMode` is `local-whisper`. Its exact counterpart on the
   * transcription axis (ADR-0017): Home offers the engine *and* its model as
   * one choice, because "Whisper" alone does not say whether it hears 99
   * languages or only English. Absent in sessions stored before it existed;
   * the Settings default applies then. Parakeet ships one model, so this
   * field says nothing about it.
   */
  transcriptionModelId?: string;
}

export function isSessionSettings(value: unknown): value is SessionSettings {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isAudioMode(v["audioMode"]) &&
    (v["captureDisplayId"] === null || typeof v["captureDisplayId"] === "string") &&
    isTranscriptionMode(v["transcriptionMode"]) &&
    (isAnswerPreferences(v["answers"]) || isReasoningMode(v["reasoningMode"])) &&
    (v["transcriptionModelId"] === undefined || typeof v["transcriptionModelId"] === "string")
  );
}

const MIGRATION_DEPS = {
  defaultLocalModelId: DEFAULT_LLM_MODEL_ID,
  isLocalModelId: (id: string) => llmCatalogEntry(id) !== null,
};

/**
 * The answer preferences a session runs with: its own `answers`, or, for a
 * session stored before they existed, the migration of its legacy
 * `reasoningMode` / `localReasoningModelId`.
 */
export function sessionAnswers(settings: SessionSettings): AnswerPreferences {
  if (isAnswerPreferences(settings.answers)) return settings.answers;
  return migrateAnswerPreferences(
    {
      // Also rebuilds a stored `answers` that predates `localModelId`.
      answers: settings.answers,
      legacy: {
        reasoningMode: settings.reasoningMode,
        localReasoningModelId: settings.localReasoningModelId,
      },
    },
    MIGRATION_DEPS,
  ).preferences;
}

/**
 * The answer preferences a session's digest resolves against. A session with
 * its own `answers` digests on them (ADR-0019). A record from before `answers`
 * existed carries only a legacy `reasoningMode`: when it was recorded, cloud
 * answers were paused (ADR-0068), so its Asks ran on this Mac whatever the
 * mode said, and its digest keeps doing the same instead of needing a key the
 * person may never have added.
 */
export function digestAnswers(settings: SessionSettings): AnswerPreferences {
  const answers = sessionAnswers(settings);
  if (isAnswerPreferences(settings.answers)) return answers;
  return { ...answers, tier: "LOCAL", vendor: "LLAMA_CPP", modelId: answers.localModelId };
}

/**
 * What `session:start` records for a requested session: every field copied by
 * name, `answers` rebuilt field by field through the migration (so an extra key
 * such as an `apiKey` never reaches `session.json`), and the legacy
 * `reasoningMode` / `localReasoningModelId` left out.
 */
export function recordableSessionSettings(settings: SessionSettings): SessionSettings {
  const recorded: SessionSettings = {
    audioMode: settings.audioMode,
    captureDisplayId: settings.captureDisplayId,
    transcriptionMode: settings.transcriptionMode,
    answers: migrateAnswerPreferences({ answers: sessionAnswers(settings) }, MIGRATION_DEPS)
      .preferences,
  };
  if (settings.transcriptionModelId !== undefined) {
    recorded.transcriptionModelId = settings.transcriptionModelId;
  }
  return recorded;
}

/** A stored session written before `localModelId` existed: its `answers` gets one through the migration. */
function withLocalModelId(v: Record<string, unknown>): Record<string, unknown> {
  const answers = v["answers"];
  if (
    typeof answers !== "object" ||
    answers === null ||
    (answers as Record<string, unknown>)["version"] !== 1 ||
    (answers as Record<string, unknown>)["localModelId"] !== undefined
  ) {
    return v;
  }
  return {
    ...v,
    answers: migrateAnswerPreferences({ answers, legacy: v }, MIGRATION_DEPS).preferences,
  };
}

/**
 * A *stored* session's settings, read back: what `isSessionSettings` accepts,
 * plus a transcription mode retired since the record was written (ADR-0025),
 * normalised through `migrateTranscriptionMode`. `null` for anything else.
 *
 * `isSessionSettings` stays strict because it guards what a renderer may ask
 * a *new* session to use; a record on disk is history, and refusing it as
 * corrupt made the digest fall back to the global reasoning mode instead of
 * the one the session ran with.
 */
export function readSessionSettings(value: unknown): SessionSettings | null {
  if (typeof value !== "object" || value === null) return null;
  const v = withLocalModelId(value as Record<string, unknown>);
  const mode = v["transcriptionMode"];
  if (!isRetiredTranscriptionMode(mode)) return isSessionSettings(v) ? v : null;
  const normalised = { ...v, transcriptionMode: migrateTranscriptionMode(mode).mode };
  return isSessionSettings(normalised) ? normalised : null;
}

export interface CurrentSession {
  sessionId: string;
  profileSlug: string;
  /** Epoch ms; the widget's timer counts from here. */
  startedAt: number;
  settings: SessionSettings;
}

/**
 * A digest that failed and is waiting on a person: terminal `failed`
 * (D24's attempt cap was reached), or `pending` *with* a recorded
 * `lastError` — a previous attempt failed below the cap and the automatic
 * resume never fired again (ADR-0019). `refused` is deliberately not
 * included: a confidential profile refuses identically every time, so a
 * bulk retry would spend nothing and change nothing. One definition shared
 * by History's retry buttons (renderer) and `SessionManager`'s bulk
 * re-digest (main), so the count the button shows is the set main runs.
 */
export function digestAwaitsRetry(digest: SessionDigestState): boolean {
  return (
    digest.status === "failed" || (digest.status === "pending" && digest.lastError !== undefined)
  );
}

/** What `session:redigest-failed` answers: every session id it queued, in the order they will run. */
export interface RedigestFailedResult {
  sessionIds: string[];
}

/** main -> renderer, broadcast on `session:digest-finished` — see `session.ipc.ts`. */
export interface SessionDigestFinishedPayload {
  sessionId: string;
  outcome: DigestRunOutcome;
}
