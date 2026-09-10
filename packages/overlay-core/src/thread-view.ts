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
 * - A recent screenshot attaches to the next question within a 30s window
 *   (a screenshot and the question that uses it are one gesture).
 */

import type { AskEvent, ScreenEvent, SessionEvent, Speaker } from "./session-context";

export const DEFAULT_SPEECH_MERGE_WINDOW_MS = 8_000;
export const DEFAULT_SCREENSHOT_ATTACH_WINDOW_MS = 30_000;

/**
 * How long one speech row may span before the merge stops extending it
 * (`docs/superpowers/specs/2026-09-09-thread-turn-boundaries-design.md`).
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
  screenshotAttachWindowMs?: number;
  speechSoftSpanMs?: number;
  speechHardSpanMs?: number;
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
  text: string;
  startedAt: number;
  endedAt: number;
  echo?: true;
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
}

export interface ChecklistThreadRow {
  kind: "checklist";
  itemId: string;
  status: string;
  t: number;
}

export type ThreadRow = SpeechThreadRow | ScreenThreadRow | AskThreadRow | ChecklistThreadRow;

function toAttachedScreenshot(screen: ScreenEvent): AttachedScreenshot {
  return { imageRef: screen.imageRef, t: screen.t };
}

function toAskRow(
  event: AskEvent,
  lastScreenshot: ScreenEvent | undefined,
  windowMs: number,
): AskThreadRow {
  const delta = lastScreenshot ? event.t - lastScreenshot.t : Number.POSITIVE_INFINITY;
  const attachedScreenshot =
    lastScreenshot && delta >= 0 && delta <= windowMs
      ? toAttachedScreenshot(lastScreenshot)
      : undefined;
  return {
    kind: "ask",
    question: event.question,
    answer: event.answer,
    t: event.t,
    attachedScreenshot,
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
  const screenshotAttachWindowMs =
    options.screenshotAttachWindowMs ?? DEFAULT_SCREENSHOT_ATTACH_WINDOW_MS;
  const speechSoftSpanMs = options.speechSoftSpanMs ?? DEFAULT_SPEECH_SOFT_SPAN_MS;
  const speechHardSpanMs = options.speechHardSpanMs ?? DEFAULT_SPEECH_HARD_SPAN_MS;

  const sorted = [...events].sort((a, b) => a.t - b.t);
  const rows: ThreadRow[] = [];
  let lastScreenshot: ScreenEvent | undefined;
  let lastSpeechIndex = -1;

  for (const event of sorted) {
    switch (event.kind) {
      case "screen": {
        lastScreenshot = event;
        rows.push({ kind: "screen", imageRef: event.imageRef, caption: event.caption, t: event.t });
        break;
      }
      case "ask": {
        rows.push(toAskRow(event, lastScreenshot, screenshotAttachWindowMs));
        break;
      }
      case "checklist": {
        rows.push({ kind: "checklist", itemId: event.itemId, status: event.status, t: event.t });
        break;
      }
      case "speech": {
        const eventEndedAt = event.t + (event.durationMs ?? 0);
        const lastSpeech =
          lastSpeechIndex >= 0 ? (rows[lastSpeechIndex] as SpeechThreadRow) : undefined;
        const sameSpeaker = lastSpeech?.speaker === event.speaker;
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

        if (lastSpeech && sameSpeaker && sameEchoStatus && withinWindow && !overBudget) {
          rows[lastSpeechIndex] = {
            ...lastSpeech,
            text: `${lastSpeech.text} ${event.text}`.trim(),
            endedAt: Math.max(lastSpeech.endedAt, eventEndedAt),
          };
        } else {
          rows.push({
            kind: "speech",
            speaker: event.speaker,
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
