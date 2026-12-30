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
import type { FreeSessionsRefusal } from "./free-sessions";
import { isSessionKind, type SessionKind } from "@invisible-assistant/overlay-core/session-kind";
import { isAudioMode, type AudioMode } from "./capture";
import { DEFAULT_LLM_MODEL_ID, llmCatalogEntry } from "../models/llm-catalog";
import {
  isAnswerPreferences,
  readStoredAnswerPreferences,
  type AnswerPreferences,
} from "@invisible-assistant/domain/answering";
import { isTranscriptionMode, migrateTranscriptionMode, type TranscriptionMode } from "./ai";
import { isRetiredTranscriptionMode } from "@invisible-assistant/overlay-core/reasoning-selection";

/** This session's own copy of the capture and engine choices (spec "Per-session settings versus defaults"). Seeded from `AppSettings` on Home, never written back. */
export interface SessionSettings {
  audioMode: AudioMode;
  captureDisplayId: string | null;
  transcriptionMode: TranscriptionMode;
  /** Where this session's answers run and with which model (ADR-0069). */
  answers: AnswerPreferences;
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
  /**
   * Whether this call saves its audio (`call-audio.ts`): the global switch
   * resolved against the profile's override at start (`resolveSaveCallAudio`),
   * frozen here so a Settings change mid-call never starts or stops a
   * recording. Absent on sessions stored before it existed = `false`.
   */
  saveCallAudio?: boolean;
  /** How the session is held (ADR-0088). Absent on sessions stored before it existed = `call`. */
  kind?: SessionKind;
}

export function isSessionSettings(value: unknown): value is SessionSettings {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isAudioMode(v["audioMode"]) &&
    (v["captureDisplayId"] === null || typeof v["captureDisplayId"] === "string") &&
    isTranscriptionMode(v["transcriptionMode"]) &&
    isAnswerPreferences(v["answers"]) &&
    (v["transcriptionModelId"] === undefined || typeof v["transcriptionModelId"] === "string") &&
    (v["saveCallAudio"] === undefined || typeof v["saveCallAudio"] === "boolean") &&
    (v["kind"] === undefined || isSessionKind(v["kind"]))
  );
}

const STORED_PREFERENCES_DEPS = {
  defaultLocalModelId: DEFAULT_LLM_MODEL_ID,
  isLocalModelId: (id: string) => llmCatalogEntry(id) !== null,
};

/** The answer preferences a session runs with: the one accessor, so a later change of shape has one seam. */
export function sessionAnswers(settings: SessionSettings): AnswerPreferences {
  return settings.answers;
}

/**
 * What `session:start` records for a requested session: every field copied by
 * name, `answers` rebuilt field by field through the stored-preferences reader
 * (so an extra key such as an `apiKey` never reaches `session.json`).
 */
export function recordableSessionSettings(settings: SessionSettings): SessionSettings {
  const recorded: SessionSettings = {
    audioMode: settings.audioMode,
    captureDisplayId: settings.captureDisplayId,
    transcriptionMode: settings.transcriptionMode,
    answers: readStoredAnswerPreferences(settings.answers, STORED_PREFERENCES_DEPS).preferences,
  };
  if (settings.transcriptionModelId !== undefined) {
    recorded.transcriptionModelId = settings.transcriptionModelId;
  }
  if (settings.saveCallAudio !== undefined) {
    recorded.saveCallAudio = settings.saveCallAudio;
  }
  if (settings.kind !== undefined) {
    recorded.kind = settings.kind;
  }
  return recorded;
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
  const v = value as Record<string, unknown>;
  const mode = v["transcriptionMode"];
  if (!isRetiredTranscriptionMode(mode)) return isSessionSettings(v) ? v : null;
  const normalised = { ...v, transcriptionMode: migrateTranscriptionMode(mode).mode };
  return isSessionSettings(normalised) ? normalised : null;
}

export interface CurrentSession {
  sessionId: string;
  profileSlug: string;
  /** Epoch ms the call started (its first part); the replay's timeline origin. */
  startedAt: number;
  settings: SessionSettings;
  /** 0-based part of the call now running (ADR-0083). Absent = part 0. */
  partIndex?: number;
  /** Epoch ms the running part started; the rail's timer counts from here. Absent = `startedAt`. */
  partStartedAt?: number;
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

/** A History call the free-sessions policy refused; it was not queued. */
export interface RefusedSession {
  sessionId: string;
  code: FreeSessionsRefusal;
}

/** What `session:generate-digest` answers: `refused` when free sessions refuse the manual run. */
export interface DigestActionRefusal {
  refused?: FreeSessionsRefusal;
}

/** What `session:redigest-failed` and `session:resummarize` answer: the ids queued in run order, and the calls skipped by refusal. */
export interface RedigestFailedResult {
  sessionIds: string[];
  refused: RefusedSession[];
}

/** main -> renderer, broadcast on `session:digest-finished` — see `session.ipc.ts`. */
export interface SessionDigestFinishedPayload {
  sessionId: string;
  outcome: DigestRunOutcome;
}
