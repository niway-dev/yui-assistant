/**
 * Thread projection: turns the raw, durable event array into the rows a UI
 * actually renders. Per N7 / `09-reimplementation-reference.md` §4, this is
 * a pure *projection* — persistence (`event-log.ts`) keeps raw events, this
 * module never writes anything back. The live view and a stored session
 * render identically because both call this same function over the same
 * events.
 *
 * Two documented defaults, carried from §4's own prose (a permitted input —
 * product behaviour, not upstream code):
 * - Adjacent same-speaker speech fragments merge within an 8s window
 *   (VAD emits one segment per pause, so one spoken sentence often arrives
 *   in pieces).
 */

import type {
  AskActionKind,
  AskEvent,
  AskOutcome,
  AskSourceMode,
  AskSources,
  GapReason,
  SessionEvent,
  Speaker,
  VoiceId,
} from "./session-context";
import { resolveSessionSpeakers, type ResolvedVoice, type SessionSpeakers } from "./speakers";

export const DEFAULT_SPEECH_MERGE_WINDOW_MS = 8_000;

/**
 * How long one speech row may span before the merge stops extending it
 * (`docs/specs/2026-09-09-thread-turn-boundaries-design.md`).
 *
 * The merge window above has no ceiling of its own: a fluent speaker never
 * pauses for 8 s, so without these every fragment of a monologue joins the
 * same row, indefinitely — one bubble carrying three minutes under a single
 * time. The soft budget closes a row at the next sentence end once it would
 * pass 60 s; the hard cap closes it regardless once it would pass 120 s, the
 * answer for speech that never ends a sentence or lost its punctuation.
 */
export const DEFAULT_SPEECH_SOFT_SPAN_MS = 60_000;
export const DEFAULT_SPEECH_HARD_SPAN_MS = 120_000;

export interface ThreadProjectionOptions {
  speechMergeWindowMs?: number;
  speechSoftSpanMs?: number;
  speechHardSpanMs?: number;
  speakers?: SessionSpeakers | null;
}

/** Terminal punctuation, optionally followed by a closing quote or bracket. */
const SENTENCE_END = /[.?!…]["'”’»)\]]*$/u;

/**
 * Whether a row's text is a place the soft span budget may close it. Whisper
 * punctuates its output in both of this app's languages, so in practice this
 * is true at every spoken sentence end.
 */
export function endsSentence(text: string): boolean {
  return SENTENCE_END.test(text.trimEnd());
}

export interface SpeechThreadRow {
  kind: "speech";
  speaker: Speaker;
  /** Canonical voice id resolved for this row, or `null` for an unattributed segment on a multi-voice channel. Always set by `projectThread`; optional so hand-built fixtures stay valid. */
  voiceId?: VoiceId | null;
  /** Resolved speaker name, number and palette for this row. Always set by `projectThread`; optional so hand-built fixtures stay valid. */
  resolvedSpeaker?: ResolvedVoice;
  text: string;
  startedAt: number;
  endedAt: number;
  echo?: true;
}

/** A span of audio that was never transcribed (ADR-0037), shown as one muted row in order. */
export interface GapThreadRow {
  kind: "gap";
  channel: "mic" | "system";
  durationMs: number;
  reason: GapReason;
  t: number;
}

/** Where a resumed call's next part begins (ADR-0083): "Part 2 · resumed 13:40". `index` is 0-based. */
export interface PartThreadRow {
  kind: "part";
  index: number;
  t: number;
}

export interface ScreenThreadRow {
  kind: "screen";
  imageRef: string;
  caption?: string;
  t: number;
}

export interface AttachedScreenshot {
  imageRef: string;
  t: number;
}

export interface AskThreadRow {
  kind: "ask";
  /** `null` means "asked about the call" — see `AskEvent.question`. Passed through unchanged; this projection never substitutes anything for it. */
  question: string | null;
  answer: string;
  t: number;
  attachedScreenshot?: AttachedScreenshot;
  /** Passed through from `AskEvent.mode`; `undefined` for an answer logged before the boundary was recorded. */
  mode?: AskSourceMode;
  askId?: string;
  action?: AskActionKind;
  sources?: AskSources;
  evidenceRef?: string;
  explanation?: { text: string; t: number };
  /** Passed through from `AskEvent.outcome` unchanged — see its own doc comment. Present only on a failed attempt's row, never on a completed answer. */
  outcome?: AskOutcome;
  /** Passed through from `AskEvent.finishReason`: `"length"` when the answer was cut at the model's length limit. */
  finishReason?: "length";
  /** Passed through from `AskEvent.modelId`: the model that produced `answer`. */
  modelId?: string;
  /** Passed through from `AskEvent.requestedModelId`: present only when a fallback answered. */
  requestedModelId?: string;
}

export interface ChecklistThreadRow {
  kind: "checklist";
  itemId: string;
  status: string;
  t: number;
}

export interface RecapThreadRow {
  kind: "recap";
  recapId: string;
  coverageStartMs: number;
  coverageEndMs: number;
  text: string;
  t: number;
  /** Passed through from `RecapEvent.modelId`: the model that wrote this recap. */
  modelId: string;
}

export type ThreadRow =
  | SpeechThreadRow
  | ScreenThreadRow
  | AskThreadRow
  | ChecklistThreadRow
  | RecapThreadRow
  | GapThreadRow
  | PartThreadRow;

function toAskRow(event: AskEvent): AskThreadRow {
  return {
    kind: "ask",
    question: event.question,
    answer: event.answer,
    t: event.t,
    ...(event.imageRef ? { attachedScreenshot: { imageRef: event.imageRef, t: event.t } } : {}),
    ...(event.mode ? { mode: event.mode } : {}),
    ...(event.askId ? { askId: event.askId } : {}),
    ...(event.action ? { action: event.action } : {}),
    ...(event.sources ? { sources: event.sources } : {}),
    ...(event.evidenceRef ? { evidenceRef: event.evidenceRef } : {}),
    ...(event.outcome ? { outcome: event.outcome } : {}),
    ...(event.finishReason ? { finishReason: event.finishReason } : {}),
    ...(event.modelId ? { modelId: event.modelId } : {}),
    ...(event.requestedModelId ? { requestedModelId: event.requestedModelId } : {}),
  };
}

/**
 * Projects a raw, chronological event array into UI rows. Events are sorted
 * by `t` defensively before merging — the writer always appends in order,
 * but a projection should not silently misbehave if a caller hands it
 * something unsorted (e.g. events merged from two sources).
 */
export function projectThread(
  events: readonly SessionEvent[],
  options: ThreadProjectionOptions = {},
): ThreadRow[] {
  const speechMergeWindowMs = options.speechMergeWindowMs ?? DEFAULT_SPEECH_MERGE_WINDOW_MS;
  const speechSoftSpanMs = options.speechSoftSpanMs ?? DEFAULT_SPEECH_SOFT_SPAN_MS;
  const speechHardSpanMs = options.speechHardSpanMs ?? DEFAULT_SPEECH_HARD_SPAN_MS;

  const sorted = [...events].sort((a, b) => a.t - b.t);
  const resolved = resolveSessionSpeakers(events, options.speakers);
  const rows: ThreadRow[] = [];
  let lastSpeechIndex = -1;

  for (const event of sorted) {
    switch (event.kind) {
      case "screen": {
        rows.push({ kind: "screen", imageRef: event.imageRef, caption: event.caption, t: event.t });
        break;
      }
      case "ask": {
        rows.push(toAskRow(event));
        break;
      }
      case "checklist": {
        rows.push({ kind: "checklist", itemId: event.itemId, status: event.status, t: event.t });
        break;
      }
      case "gap": {
        rows.push({
          kind: "gap",
          channel: event.channel,
          durationMs: event.durationMs,
          reason: event.reason,
          t: event.t,
        });
        // Speech never merges across a hole: the words on either side of a
        // gap were not said one after the other.
        lastSpeechIndex = -1;
        break;
      }
      case "part": {
        rows.push({ kind: "part", index: event.index, t: event.t });
        // A new part is a new stretch of the call: speech never merges across it.
        lastSpeechIndex = -1;
        break;
      }
      case "recap": {
        rows.push({
          kind: "recap",
          recapId: event.recapId,
          coverageStartMs: event.coverageStartMs,
          coverageEndMs: event.coverageEndMs,
          text: event.text,
          t: event.t,
          modelId: event.modelId,
        });
        break;
      }
      case "explanation": {
        const parentIndex = rows.findIndex(
          (row) => row.kind === "ask" && row.askId === event.parentAskId,
        );
        if (parentIndex === -1) break; // an orphan explanation has no row to live under
        const parent = rows[parentIndex] as AskThreadRow;
        rows[parentIndex] = { ...parent, explanation: { text: event.text, t: event.t } };
        break;
      }
      case "speech": {
        const eventEndedAt = event.t + (event.durationMs ?? 0);
        const voice = resolved.voiceOf(event);
        const lastSpeech =
          lastSpeechIndex >= 0 ? (rows[lastSpeechIndex] as SpeechThreadRow) : undefined;
        const sameSpeaker = lastSpeech?.speaker === event.speaker;
        const sameVoice = lastSpeech?.voiceId === voice.voiceId;
        const sameEchoStatus = Boolean(lastSpeech?.echo) === Boolean(event.echo);
        const withinWindow =
          lastSpeech !== undefined && event.t - lastSpeech.endedAt <= speechMergeWindowMs;

        // The span budget, checked *before* this fragment joins and against the
        // row's text *without* it. So a row whose text already ends a sentence
        // closes at or a little under the soft budget, and one that does not
        // takes the fragment, crosses the budget, and closes at the next
        // sentence end — or at the hard cap, mid-sentence, if none arrives.
        // Both decisions read only the row as it stands, which is what keeps
        // earlier rows fixed while events arrive in order.
        const wouldSpan = lastSpeech ? eventEndedAt - lastSpeech.startedAt : 0;
        const overBudget =
          lastSpeech !== undefined &&
          (wouldSpan > speechHardSpanMs ||
            (wouldSpan > speechSoftSpanMs && endsSentence(lastSpeech.text)));

        if (
          lastSpeech &&
          sameSpeaker &&
          sameVoice &&
          sameEchoStatus &&
          withinWindow &&
          !overBudget
        ) {
          rows[lastSpeechIndex] = {
            ...lastSpeech,
            text: `${lastSpeech.text} ${event.text}`.trim(),
            endedAt: Math.max(lastSpeech.endedAt, eventEndedAt),
          };
        } else {
          rows.push({
            kind: "speech",
            speaker: event.speaker,
            voiceId: voice.voiceId,
            resolvedSpeaker: voice,
            text: event.text,
            startedAt: event.t,
            endedAt: eventEndedAt,
            echo: event.echo,
          });
          lastSpeechIndex = rows.length - 1;
        }
        break;
      }
      default: {
        const exhaustive: never = event;
        throw new Error(`thread-view: unhandled event kind: ${JSON.stringify(exhaustive)}`);
      }
    }
  }

  return rows;
}
