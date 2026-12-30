/**
 * The durable event shapes and the session that accumulates them.
 *
 * Per N7 ("raw events are the durable truth"), these are the only shapes an
 * {@link EventLogWriter} (see `event-log.ts`) ever appends — everything the UI
 * shows is a *projection* over this array (`thread-view.ts`), never a second
 * source of truth. Shapes match `09-reimplementation-reference.md` §4 exactly:
 *
 * ```
 * { t, kind: 'speech', speaker: 'them' | 'me', text }
 * { t, kind: 'screen', imageRef, caption? }
 * { t, kind: 'ask', question, answer }
 * { t, kind: 'checklist', itemId, status }
 * ```
 */

import type { FreeSessionsRefusal } from "./free-sessions";

/** Channel labelling, not diarisation (N5 / D6): the source stream decides the label. */
export type Speaker = "them" | "me";

/**
 * A voice cluster inside one capture channel (ADR-0096), e.g. `"them:2"`.
 * The channel prefix always matches the event's `speaker`; the number is
 * 1-based, call-wide unique in display, and never shared across channels.
 */
export type VoiceId = `${Speaker}:${number}`;

const VOICE_ID_PATTERN = /^(me|them):([1-9]\d*)$/;

/** Runtime guard for a {@link VoiceId}: rejects zero, leading zeros and anything past `MAX_SAFE_INTEGER`. */
export function isVoiceId(value: unknown): value is VoiceId {
  if (typeof value !== "string") return false;
  const match = VOICE_ID_PATTERN.exec(value);
  if (!match) return false;
  return Number.isSafeInteger(Number(match[2]));
}

interface BaseSessionEvent {
  /**
   * Epoch milliseconds of the event's own moment (speech onset, screenshot
   * time, ask time). Not guaranteed monotonic across a log: a transcription
   * lands after the audio it describes, so a `speech` event can be appended
   * after a `screen` event with a later `t`. Consumers that care about order
   * sort by `t` (`thread-view.ts`, `transcript-md.ts`, `digest.ts`).
   */
  t: number;
}

export interface SpeechEvent extends BaseSessionEvent {
  kind: "speech";
  speaker: Speaker;
  /**
   * Channel-scoped voice cluster assigned by local diarization (ADR-0096).
   * Absent on older sessions, when diarization is unavailable, or when the
   * segment was too short to embed; never mutated after append. When present
   * it must belong to this event's `speaker` channel.
   */
  voiceId?: VoiceId;
  text: string;
  /** How long the turn lasted, in ms (audio time). Absent on events written before this field existed. */
  durationMs?: number;
  /**
   * Set by `echo-filter.ts` per D23: a mic turn that closely matches a
   * recent system-channel turn is *flagged*, never deleted or mutated away.
   * Absent (not `false`) on an event that was never evaluated for echo.
   */
  echo?: true;
  /**
   * How sure the engine was of this turn, 0..1: `exp(mean token log
   * probability)` over the kept text (Parakeet via sherpa-onnx). Absent when
   * the engine gave no per-token scores, and on events written before the
   * field existed; absent is "no opinion", never 0.
   */
  confidence?: number;
  /**
   * The turn's words with their times, ms relative to `t` (`s` start, `e`
   * end, `e >= s`). Absent when the engine reported no per-token times, and
   * on older events. Only the engine's output: a person's edit in the Call
   * replay (`review.json`) never touches it.
   */
  words?: SpeechWord[];
}

/** One word of a speech turn: `w` the word, `[s, e)` its span in ms from the event's `t`. */
export interface SpeechWord {
  w: string;
  s: number;
  e: number;
}

export interface ScreenEvent extends BaseSessionEvent {
  kind: "screen";
  /** A relative reference to a screenshot file, never inline base64 (see Phase 7's exit criterion). */
  imageRef: string;
  caption?: string;
}

export interface AskEvent extends BaseSessionEvent {
  kind: "ask";
  /**
   * `null` means "asked about the call" — the `askAboutTheCall` shortcut's
   * no-text flow (`ask-session.ts`). Main substitutes its own instruction
   * before sending anything to the provider, but that instruction is never
   * what gets recorded here: this field is what the person actually asked,
   * and for this path that is nothing. Every renderer consumer must render
   * `null` as "asked about the call" rather than falling back to an empty
   * string or the instruction text.
   */
  question: string | null;
  answer: string;
  /** The one screenshot explicitly supplied to this Ask, if any. */
  imageRef?: string;
  /**
   * Which source boundary produced this answer — the record of what the
   * provider was actually given, written at the moment it was given. Absent
   * on events logged before the boundary existed, and a renderer must read
   * that absence as "unknown", never as `general`: claiming an old answer
   * used nothing is exactly the kind of false assurance the source badges
   * exist to prevent.
   */
  mode?: AskSourceMode;
  /** All four absent on events written before 2026-09-11. */
  askId?: string;
  action?: AskActionKind;
  sources?: AskSources;
  /** `evidence/<askId>.json` relative to the session folder; absent when the snapshot could not be written. */
  evidenceRef?: string;
  /**
   * Set exactly when this event records an attempt that did not complete
   * rather than a completed answer (composer cleanup plan, PR 1, decision 3:
   * "an ask that ends in error, refused or cancelled is written to the
   * session log with that outcome"). An `error`/`refused`/`cancelled`
   * outcome always has `answer: ""`; an `interrupted` one carries exactly
   * the text the person saw before the run ended (ADR-0032). Either way
   * there is no `sources`/`evidenceRef`. Written once per attempt — the
   * interrupted row by `ask-session.ts`, the others by `ask.ipc.ts`'s
   * `runAndBroadcast` — and never for `action === "explain"` (a failed
   * explain is already reported on its parent row). Absent on every event
   * written before this field existed, and on every completed answer:
   * "is this an answer?" is the single check `outcome === undefined`.
   */
  outcome?: AskOutcome;
  /**
   * The model that produced `answer` — the one that answered, which can
   * differ from the requested one after a fallback (ADR-0034). Absent on
   * events written before 2026-10-13 and on outcome rows with no text.
   */
  modelId?: string;
  /**
   * The model the run requested, written only when a fallback answered
   * instead (`modelId` differs from it, ADR-0034). Absent when the requested
   * model answered, and on every event written before 2026-10-21.
   */
  requestedModelId?: string;
  /** Present only when the answer was cut at the model's length limit; absent means it finished normally. */
  finishReason?: "length";
}

/**
 * What kind of attempt outcome this is — never a completed answer
 * (`AskEvent.outcome`'s own doc comment). `interrupted`: the run ended
 * without the provider finishing, after some text was already shown
 * (ADR-0032).
 */
export type AskOutcomeKind = "error" | "refused" | "cancelled" | "interrupted";

/** Why an answer was interrupted (ADR-0032): Stop, a session close, the overall deadline, or a provider error after text. */
export type AskInterruptionCause = "user" | "session-closed" | "timeout" | "error";

/**
 * Which stage of the attempt failed, for the human message on the row
 * (composer cleanup plan, decision 4): `capture` (screenshot), `request`
 * (a pre-provider failure — missing profile, the confidential refusal, a
 * missing required screenshot), `answer` (the provider call itself — an
 * error, a timeout, a no-terminal stream, or a cancel at any point), `save`
 * (the completed answer's own `eventLog.append` failed after the provider
 * already finished).
 */
export type AskOutcomePhase = "capture" | "request" | "answer" | "save";

export interface AskOutcome {
  kind: AskOutcomeKind;
  phase: AskOutcomePhase;
  /** Kept only for `refused` — the reason is what the person needs. Dropped for `error`: the provider's text goes to the JSONL observability log only, under the same `askId`. Never set for `cancelled`. */
  message?: string;
  /** Set only for `refused` by the free-sessions policy; old saved rows have none. */
  code?: FreeSessionsRefusal;
  /** Set only for `interrupted`: why the answer stopped short. */
  cause?: AskInterruptionCause;
}

/** Mirrors `AskRequest["mode"]` in the desktop app's shared types; this package cannot import from there, so the two are kept in step by `ask-session.ts`, their only writer. */
export type AskSourceMode = "context" | "general";

/** Mirrors the desktop app's `AskAction`; this package cannot import it. Kept in step by `ask-session.ts`, the only writer. */
export type AskActionKind = "ask" | "assist-me" | "analyze-screen" | "explain";
export const ASK_ACTION_KINDS: readonly AskActionKind[] = [
  "ask",
  "assist-me",
  "analyze-screen",
  "explain",
];

/** What material the request was allowed to read, recorded by main as it built the request. */
export interface AskSources {
  /**
   * Whether the profile's MATERIAL — notes, checklist and history — was
   * assembled into the request. This does not track the instructions layer:
   * a profile's own instructions may still have been composed into the
   * system prompt (`policy.profileInstructions`) without this flag being
   * set, because an action like `analyze-screen` sends instructions but not
   * material.
   */
  profile: boolean;
  transcript: "none" | "bounded";
  image: boolean;
}

export interface ChecklistEvent extends BaseSessionEvent {
  kind: "checklist";
  itemId: string;
  status: string;
}

/** The on-demand explanation of one completed ask (spec 2026-09-11 §5.2). A separate event: the parent ask is never rewritten. */
export interface ExplanationEvent extends BaseSessionEvent {
  kind: "explanation";
  explanationId: string;
  parentAskId: string;
  text: string;
  modelId: string;
}

/** A manual recap of spoken conversation up to `coverageEndMs` (spec 2026-09-11 §7). One event per activation; never rewritten. */
export interface RecapEvent extends BaseSessionEvent {
  kind: "recap";
  recapId: string;
  coverageStartMs: number;
  coverageEndMs: number;
  predecessorRecapId?: string;
  text: string;
  modelId: string;
  chunks: number;
}

/**
 * Why a span of captured audio was never transcribed (ADR-0037). A closed
 * set: each surface translates it, and the model reads it as one line.
 */
export const GAP_REASONS = [
  "queue-overflow",
  "decode-failed",
  "decode-timeout",
  "engine-down",
  "input-lost",
  "context-stalled",
  "session-closed",
  "mac-asleep",
] as const;
export type GapReason = (typeof GAP_REASONS)[number];

/**
 * Audio the app captured, or should have captured, and did not transcribe
 * (ADR-0037): a dropped, failed or timed-out segment, an engine that was
 * down, or an input that died. Written down so the Thread, the digest and
 * the model all see the hole instead of reading across it as "nobody
 * spoke". `t` is the audio-time start of the lost span. Not written for
 * filter drops — those were judged non-speech.
 */
export interface GapEvent extends BaseSessionEvent {
  kind: "gap";
  channel: "mic" | "system";
  durationMs: number;
  reason: GapReason;
}

/**
 * A call resumed (ADR-0083): appended once at the start of each part after
 * the first, at the part's own start time. Projections draw a separator here
 * ("Part 2 · resumed 13:40"); nothing was said by it. `index` is 0-based, so
 * the second part is `index: 1`.
 */
export interface PartEvent extends BaseSessionEvent {
  kind: "part";
  index: number;
}

export type SessionEvent =
  | SpeechEvent
  | ScreenEvent
  | AskEvent
  | ChecklistEvent
  | ExplanationEvent
  | RecapEvent
  | GapEvent
  | PartEvent;

export type SessionEventKind = SessionEvent["kind"];

export function isSpeechEvent(event: SessionEvent): event is SpeechEvent {
  return event.kind === "speech";
}

export function isScreenEvent(event: SessionEvent): event is ScreenEvent {
  return event.kind === "screen";
}

export function isAskEvent(event: SessionEvent): event is AskEvent {
  return event.kind === "ask";
}

export function isChecklistEvent(event: SessionEvent): event is ChecklistEvent {
  return event.kind === "checklist";
}

export function isExplanationEvent(event: SessionEvent): event is ExplanationEvent {
  return event.kind === "explanation";
}

export function isRecapEvent(event: SessionEvent): event is RecapEvent {
  return event.kind === "recap";
}

export function isGapEvent(event: SessionEvent): event is GapEvent {
  return event.kind === "gap";
}

export function isPartEvent(event: SessionEvent): event is PartEvent {
  return event.kind === "part";
}

/** The speaker a gap's channel stands for: the microphone is `me`, system audio `them` (D6). */
export function gapSpeaker(event: GapEvent): Speaker {
  return event.channel === "mic" ? "me" : "them";
}

/** Whole seconds of a gap, never "0 s" for a loss that happened. */
export function gapSeconds(event: GapEvent): number {
  return Math.max(1, Math.round(event.durationMs / 1000));
}

/**
 * Why a part of a call ended (ADR-0083): the person pressed End, the app
 * quit, the Mac slept too long, or the part reached its length cap.
 */
export const PART_END_REASONS = ["ended", "quit", "sleep", "part-limit"] as const;
export type PartEndReason = (typeof PART_END_REASONS)[number];

/**
 * One stretch of a call (ADR-0083): a call is one session folder, and each
 * resume opens a new part inside it. `endedAt` is `null` while the part is
 * open.
 */
export interface SessionPart {
  /** 0-based. */
  index: number;
  startedAt: number;
  endedAt: number | null;
  /** Absent on the part still open, and on parts closed before reasons were recorded. */
  endReason?: PartEndReason;
}

/**
 * A session's parts: the stored list, or, for a session written before
 * parts existed (or never resumed), its one implicit part.
 */
export function sessionParts(session: {
  startedAt: number;
  endedAt: number | null;
  parts?: readonly SessionPart[];
}): SessionPart[] {
  if (session.parts && session.parts.length > 0) return [...session.parts];
  return [{ index: 0, startedAt: session.startedAt, endedAt: session.endedAt }];
}

/**
 * A minimal, immutable in-memory aggregate over a session's events. This is
 * deliberately not the persistence layer (`event-log.ts` owns that) — it is
 * the shape a caller holds in memory while a session is live, and the shape
 * `thread-view.ts` projects from.
 */
export interface SessionContext {
  readonly sessionId: string;
  readonly startedAt: number;
  readonly events: readonly SessionEvent[];
}

export function createSessionContext(sessionId: string, startedAt: number): SessionContext {
  return { sessionId, startedAt, events: [] };
}

/** Pure append: returns a new context, never mutates the one passed in. */
export function appendSessionEvent(context: SessionContext, event: SessionEvent): SessionContext {
  return { ...context, events: [...context.events, event] };
}
