/**
 * The Call replay's transcript, as pure data: stored `speech` events become
 * segments on the replay's `sessionMs` timeline (see "Timeline" in
 * `shared/types/call-audio.ts`), with the person's review (`review.json`)
 * folded in. No React here; the page and its tests share these functions.
 */
import {
  speechSegmentKey,
  type CallAudioTrack,
  type SessionEvent,
  type SessionReview,
} from "@shared/types";

/** A speech event without `durationMs` (written before the field existed) is assumed this long. */
export const DEFAULT_SEGMENT_MS = 2_000;

export interface ReplaySegment {
  /** `speechSegmentKey(event)`: the review's key for this segment. */
  key: string;
  track: CallAudioTrack;
  /** `sessionMs`. */
  startMs: number;
  endMs: number;
  /** What the transcriber wrote; never changed by an edit. */
  text: string;
  /** The person's correction, when there is one. */
  editedText?: string;
  /** Marked as wrong by the person. */
  flagged: boolean;
  /** Looks unreliable by the review heuristic (`suspectSegment`). */
  suspect: boolean;
  /** The echo filter flagged this mic turn as the other side's voice (D23). */
  echo: boolean;
}

/** A turn: consecutive segments of one speaker, shown under one header. */
export interface ReplayTurn {
  track: CallAudioTrack;
  segments: ReplaySegment[];
}

/** An ask (Yui answered) on the timeline. */
export interface AskMarker {
  key: string;
  atMs: number;
  /** `null` = asked about the call, with no typed question. */
  question: string | null;
  answer: string;
}

type SpeechLike = Extract<SessionEvent, { kind: "speech" }>;
type AskLike = Extract<SessionEvent, { kind: "ask" }>;

/** The text a segment shows and exports: the correction when there is one. */
export function displayText(segment: ReplaySegment): string {
  return segment.editedText ?? segment.text;
}

/** Shown in Review and counted under Flagged: marked by the person or suspect by the heuristic. */
export function needsReview(segment: ReplaySegment): boolean {
  return segment.flagged || segment.suspect;
}

function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter((word) => word.length > 0);
}

/**
 * The spec's stand-in for a confidence score, which the transcriber does not
 * record (spec open point N1): too many words for the time (< 400 ms with
 * more than 3 words), a word repeated three times in a row (a decoding
 * loop), or an echo-flagged mic turn.
 */
export function suspectSegment(
  segment: Pick<ReplaySegment, "startMs" | "endMs" | "text" | "echo">,
): boolean {
  if (segment.echo) return true;
  const words = wordsOf(segment.text);
  if (segment.endMs - segment.startMs < 400 && words.length > 3) return true;
  const normalized = words.map((word) => word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ""));
  for (let i = 2; i < normalized.length; i += 1) {
    const word = normalized[i];
    if (word && word === normalized[i - 1] && word === normalized[i - 2]) return true;
  }
  return false;
}

/** Every speech event as a segment, sorted by start. Events before `startedAt` clamp to 0. */
export function segmentsFromEvents(
  events: readonly SessionEvent[],
  startedAt: number,
  review: SessionReview,
): ReplaySegment[] {
  const segments: ReplaySegment[] = [];
  for (const event of events) {
    if (event.kind !== "speech") continue;
    const speech = event as SpeechLike;
    const key = speechSegmentKey(speech);
    const startMs = Math.max(0, speech.t - startedAt);
    const duration =
      typeof speech.durationMs === "number" && speech.durationMs > 0
        ? speech.durationMs
        : DEFAULT_SEGMENT_MS;
    const base = {
      key,
      track: speech.speaker,
      startMs,
      endMs: startMs + duration,
      text: speech.text,
      echo: speech.echo === true,
    };
    const edited = review.edits[key];
    segments.push({
      ...base,
      ...(edited !== undefined ? { editedText: edited } : {}),
      flagged: review.flagged[key] === true,
      suspect: suspectSegment(base),
    });
  }
  return segments.sort((a, b) => a.startMs - b.startMs || a.track.localeCompare(b.track));
}

/** Consecutive same-speaker runs, in order. */
export function turnsOf(segments: readonly ReplaySegment[]): ReplayTurn[] {
  const turns: ReplayTurn[] = [];
  for (const segment of segments) {
    const last = turns[turns.length - 1];
    if (last && last.track === segment.track) last.segments.push(segment);
    else turns.push({ track: segment.track, segments: [segment] });
  }
  return turns;
}

/** Index of the last segment starting at or before `ms`; -1 when none. */
export function lastStartedIndex(segments: readonly ReplaySegment[], ms: number): number {
  let low = 0;
  let high = segments.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (segments[mid]!.startMs <= ms) {
      found = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found;
}

/** How far back `activeSegmentAt` looks for an earlier, still-running segment (the two voices overlap). */
const OVERLAP_LOOKBACK = 8;

/**
 * The segment playing at `ms`, by binary search over the start-sorted list.
 * When the two voices overlap, the latest-started segment that is still
 * running wins. `null` in a silence.
 */
export function activeSegmentAt(
  segments: readonly ReplaySegment[],
  ms: number,
): ReplaySegment | null {
  const last = lastStartedIndex(segments, ms);
  for (let i = last; i >= 0 && i > last - OVERLAP_LOOKBACK; i -= 1) {
    const segment = segments[i]!;
    if (ms < segment.endMs) return segment;
  }
  return null;
}

/** The ask events on the timeline, in order. */
export function askMarkersFromEvents(
  events: readonly SessionEvent[],
  startedAt: number,
): AskMarker[] {
  return events
    .filter((event): event is AskLike => event.kind === "ask")
    .map((ask) => ({
      key: `ask-${ask.t}`,
      atMs: Math.max(0, ask.t - startedAt),
      question: ask.question,
      answer: ask.answer,
    }))
    .sort((a, b) => a.atMs - b.atMs);
}

/** The segment an answer followed: the last one that started before it. */
export function segmentBefore(
  segments: readonly ReplaySegment[],
  ms: number,
): ReplaySegment | null {
  const index = lastStartedIndex(segments, ms);
  return index >= 0 ? segments[index]! : null;
}

/**
 * A line split around the word being spoken, by the elapsed fraction of the
 * segment (no word timestamps exist, so the highlight advances evenly).
 */
export function splitAtWord(
  text: string,
  fraction: number,
): { before: string; word: string; after: string } {
  const words = wordsOf(text);
  if (words.length === 0) return { before: "", word: "", after: "" };
  const clamped = Math.min(1, Math.max(0, fraction));
  const index = Math.min(words.length - 1, Math.floor(clamped * words.length));
  const before = words.slice(0, index).join(" ");
  const after = words.slice(index + 1).join(" ");
  return {
    before: before ? `${before} ` : "",
    word: words[index]!,
    after: after ? ` ${after}` : "",
  };
}

// ---------------------------------------------------------------- time formatting

/** `m:ss`, or `h:mm:ss` from one hour (the transport and the rows). */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/** `HH:MM:SS<sep>mmm`, the cue time of SubRip (`,`) and WebVTT (`.`). */
function cueTime(ms: number, separator: "," | "."): string {
  const value = Math.max(0, Math.round(ms));
  const hours = Math.floor(value / 3_600_000);
  const minutes = Math.floor((value % 3_600_000) / 60_000);
  const seconds = Math.floor((value % 60_000) / 1000);
  const millis = value % 1000;
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${separator}${pad(millis, 3)}`;
}

// ---------------------------------------------------------------- transcript export

export type SpeakerLabels = Record<CallAudioTrack, string>;

/** One line per segment: `[m:ss] Me: text`. */
export function toTxt(segments: readonly ReplaySegment[], labels: SpeakerLabels): string {
  return segments
    .map(
      (segment) =>
        `[${formatClock(segment.startMs)}] ${labels[segment.track]}: ${oneLine(displayText(segment))}`,
    )
    .join("\n")
    .concat(segments.length > 0 ? "\n" : "");
}

/** SubRip: numbered cues, `HH:MM:SS,mmm --> HH:MM:SS,mmm`, the speaker as a prefix. */
export function toSrt(segments: readonly ReplaySegment[], labels: SpeakerLabels): string {
  return segments
    .map(
      (segment, index) =>
        `${index + 1}\n${cueTime(segment.startMs, ",")} --> ${cueTime(segment.endMs, ",")}\n` +
        `${labels[segment.track]}: ${oneLine(displayText(segment))}\n`,
    )
    .join("\n");
}

/** WebVTT: the speaker as a voice span (`<v Me>`), so players can style or show it. */
export function toVtt(segments: readonly ReplaySegment[], labels: SpeakerLabels): string {
  const cues = segments.map(
    (segment) =>
      `${cueTime(segment.startMs, ".")} --> ${cueTime(segment.endMs, ".")}\n` +
      `<v ${labels[segment.track]}>${escapeVtt(oneLine(displayText(segment)))}\n`,
  );
  return ["WEBVTT\n", ...cues].join("\n");
}

function oneLine(text: string): string {
  return text.replace(/\s*\n\s*/g, " ").trim();
}

/** `<`, `>` and `&` are markup in a WebVTT cue. */
function escapeVtt(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** "29 MB", "850 KB", "1.2 GB" — the size "Delete audio" names. */
export function formatBytes(bytes: number, locale: string): string {
  const units = ["B", "KB", "MB", "GB"] as const;
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const digits = value < 10 && unit > 0 ? 1 : 0;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value)} ${units[unit]}`;
}
