/**
 * The Call replay's transcript, as pure data: stored `speech` events become
 * segments on the replay's `sessionMs` timeline (see "Timeline" in
 * `shared/types/call-audio.ts`), with the person's review (`review.json`)
 * folded in. No React here; the page and its tests share these functions.
 */
import { REVIEW_CONFIDENCE_THRESHOLD } from "@shared/types/call-audio";
import {
  formatSpeakerTextLabel,
  resolveSessionSpeakers,
  speechSegmentKey,
  type CallAudioTrack,
  type SessionEvent,
  type SessionReview,
  type SessionSpeakers,
  type SpeakerTextCopy,
  type VoiceId,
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
  /** Looks unreliable (`suspectSegment`): `suspectReason !== null`. */
  suspect: boolean;
  /** Why Review flags it on its own; `null` when it does not. */
  suspectReason: SuspectReason | null;
  /** The echo filter flagged this mic turn as the other side's voice (D23). */
  echo: boolean;
  /** The engine's confidence, 0..1, when the event stored one. */
  confidence?: number;
  /** The engine's words on the `sessionMs` timeline, when the event stored them. */
  words?: ReplayWord[];
  /** Resolved canonical voice for this segment; `null` = unattributed on a multi-voice channel (ADR-0096). */
  voiceId: VoiceId | null;
  /** Display label resolved through `speakers.json`: a name, `Speaker N`, or plain `Me`/`Them`. */
  speakerLabel: string;
  /** Palette slot from the resolved voice (`0..`, 6 colors in CSS), for the speaker dot. */
  speakerColorIndex: number;
  /** The person reassigned this segment by hand (`speakers.json` overrides). */
  isSpeakerOverridden: boolean;
}

/** One word of a segment, `[startMs, endMs)` in `sessionMs`. */
export interface ReplayWord {
  text: string;
  startMs: number;
  endMs: number;
}

/**
 * Why Review flags a segment by itself: the stored confidence is low, the
 * text looks garbled (the fallback heuristic, for calls with no confidence),
 * or the mic turn is an echo of the other side.
 */
export type SuspectReason = "low-confidence" | "garbled" | "echo";

/** A turn: consecutive segments of one voice on one channel, shown under one header. */
export interface ReplayTurn {
  track: CallAudioTrack;
  /** Canonical voice of the turn, or `null` for unattributed segments on a multi-voice channel. */
  voiceId: VoiceId | null;
  speakerLabel: string;
  speakerColorIndex: number;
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
 * The text heuristic Review used before speech events stored a confidence,
 * and still uses for calls that have none: too many words for the time
 * (< 400 ms with more than 3 words), or a word repeated three times in a row
 * (a decoding loop).
 */
function looksGarbled(segment: Pick<ReplaySegment, "startMs" | "endMs" | "text">): boolean {
  const words = wordsOf(segment.text);
  if (segment.endMs - segment.startMs < 400 && words.length > 3) return true;
  const normalized = words.map((word) => word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ""));
  for (let i = 2; i < normalized.length; i += 1) {
    const word = normalized[i];
    if (word && word === normalized[i - 1] && word === normalized[i - 2]) return true;
  }
  return false;
}

/**
 * Why Review flags a segment, or `null`. An echo-flagged mic turn always
 * counts. Otherwise a stored confidence decides alone (below
 * `REVIEW_CONFIDENCE_THRESHOLD`), and only a segment without one falls back
 * to the text heuristic (spec open point N1).
 */
export function suspectReason(
  segment: Pick<ReplaySegment, "startMs" | "endMs" | "text" | "echo" | "confidence">,
): SuspectReason | null {
  if (segment.echo) return "echo";
  if (segment.confidence !== undefined)
    return segment.confidence < REVIEW_CONFIDENCE_THRESHOLD ? "low-confidence" : null;
  return looksGarbled(segment) ? "garbled" : null;
}

/** Whether Review flags a segment by itself (`suspectReason` is not `null`). */
export function suspectSegment(
  segment: Pick<ReplaySegment, "startMs" | "endMs" | "text" | "echo" | "confidence">,
): boolean {
  return suspectReason(segment) !== null;
}

/** A stored confidence, if it is a usable 0..1 number; anything else is "no opinion". */
function storedConfidence(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1
    ? value
    : undefined;
}

/**
 * Stored `[{w, s, e}]` (ms from `t`) as words on the `sessionMs` timeline.
 * `undefined` when the field is absent or any entry is malformed: a partial
 * word list would highlight the wrong word.
 */
function storedWords(value: unknown, startMs: number): ReplayWord[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const words: ReplayWord[] = [];
  let last = -Infinity;
  for (const entry of value as unknown[]) {
    if (typeof entry !== "object" || entry === null) return undefined;
    const { w, s, e } = entry as { w?: unknown; s?: unknown; e?: unknown };
    if (typeof w !== "string" || typeof s !== "number" || typeof e !== "number") return undefined;
    if (!Number.isFinite(s) || !Number.isFinite(e) || e < s || s < last) return undefined;
    last = s;
    words.push({ text: w, startMs: startMs + s, endMs: startMs + e });
  }
  return words;
}

/**
 * Every speech event as a segment, sorted by start. Events before `startedAt`
 * clamp to 0. Speaker labels resolve through `speakers` (`speakers.json`,
 * ADR-0096); `copy` localizes the channel and numbered labels.
 */
export function segmentsFromEvents(
  events: readonly SessionEvent[],
  startedAt: number,
  review: SessionReview,
  speakers?: SessionSpeakers | null,
  copy?: Partial<SpeakerTextCopy>,
): ReplaySegment[] {
  const segments: ReplaySegment[] = [];
  const resolved = resolveSessionSpeakers(events, speakers);
  for (const event of events) {
    if (event.kind !== "speech") continue;
    const speech = event as SpeechLike;
    const key = speechSegmentKey(speech);
    const startMs = Math.max(0, speech.t - startedAt);
    // Word offsets are relative to `t` itself, so they follow the same clamp.
    const wordsOrigin = speech.t - startedAt;
    const duration =
      typeof speech.durationMs === "number" && speech.durationMs > 0
        ? speech.durationMs
        : DEFAULT_SEGMENT_MS;
    const voice = resolved.voiceOf(speech);
    const isSpeakerOverridden =
      speakers?.overrides !== undefined &&
      Object.prototype.hasOwnProperty.call(speakers.overrides, key);
    const base = {
      key,
      track: speech.speaker,
      startMs,
      endMs: startMs + duration,
      text: speech.text,
      echo: speech.echo === true,
      voiceId: voice.voiceId,
      speakerLabel: formatSpeakerTextLabel(voice, copy),
      speakerColorIndex: voice.colorIndex,
      isSpeakerOverridden,
    };
    const confidence = storedConfidence(speech.confidence);
    const words = storedWords(speech.words, wordsOrigin);
    const edited = review.edits[key];
    const reason = suspectReason({ ...base, confidence });
    segments.push({
      ...base,
      ...(confidence !== undefined ? { confidence } : {}),
      ...(words ? { words } : {}),
      ...(edited !== undefined ? { editedText: edited } : {}),
      flagged: review.flagged[key] === true,
      suspect: reason !== null,
      suspectReason: reason,
    });
  }
  return segments.sort((a, b) => a.startMs - b.startMs || a.track.localeCompare(b.track));
}

/** Consecutive runs of one voice on one channel, in order. */
export function turnsOf(segments: readonly ReplaySegment[]): ReplayTurn[] {
  const turns: ReplayTurn[] = [];
  for (const segment of segments) {
    const last = turns[turns.length - 1];
    if (last && last.track === segment.track && last.voiceId === segment.voiceId) {
      last.segments.push(segment);
    } else {
      turns.push({
        track: segment.track,
        voiceId: segment.voiceId,
        speakerLabel: segment.speakerLabel,
        speakerColorIndex: segment.speakerColorIndex,
        segments: [segment],
      });
    }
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
 * segment: the fallback for segments with no stored word times, where the
 * highlight advances evenly.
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

/**
 * Index of the word whose `[startMs, endMs)` contains `ms`, by binary search
 * over the start-sorted words; -1 before the first word, after the last, or
 * in a pause between two.
 */
export function wordIndexAt(words: readonly ReplayWord[], ms: number): number {
  let low = 0;
  let high = words.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (words[mid]!.startMs <= ms) {
      found = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found >= 0 && ms < words[found]!.endMs ? found : -1;
}

/**
 * The active line split for karaoke at `positionMs`. With stored word times
 * (and no edit, since an edit's words have no times) the highlighted word is
 * the one being spoken; between words nothing is highlighted. Without them,
 * the elapsed-fraction split. `word` is `""` when nothing is highlighted.
 */
export function karaokeParts(
  segment: ReplaySegment,
  positionMs: number,
): { before: string; word: string; after: string } {
  const text = displayText(segment);
  if (segment.words && segment.editedText === undefined) {
    const index = wordIndexAt(segment.words, positionMs);
    if (index < 0) return { before: text, word: "", after: "" };
    const shown = wordsOf(text);
    // The engine's words normally match the text one to one; when they do
    // not (an engine that splits differently), show its own words instead.
    const line = shown.length === segment.words.length ? shown : segment.words.map((w) => w.text);
    const before = line.slice(0, index).join(" ");
    const after = line.slice(index + 1).join(" ");
    return {
      before: before ? `${before} ` : "",
      word: line[index]!,
      after: after ? ` ${after}` : "",
    };
  }
  const span = Math.max(1, segment.endMs - segment.startMs);
  return splitAtWord(text, (positionMs - segment.startMs) / span);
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

/** The label an export prints for a segment: its resolved speaker name. */
function exportLabel(segment: ReplaySegment, labels?: SpeakerLabels): string {
  return segment.speakerLabel || labels?.[segment.track] || segment.track;
}

/** One line per segment: `[m:ss] Me: text`. */
export function toTxt(segments: readonly ReplaySegment[], labels?: SpeakerLabels): string {
  return segments
    .map(
      (segment) =>
        `[${formatClock(segment.startMs)}] ${exportLabel(segment, labels)}: ${oneLine(displayText(segment))}`,
    )
    .join("\n")
    .concat(segments.length > 0 ? "\n" : "");
}

/** SubRip: numbered cues, `HH:MM:SS,mmm --> HH:MM:SS,mmm`, the speaker as a prefix. */
export function toSrt(segments: readonly ReplaySegment[], labels?: SpeakerLabels): string {
  return segments
    .map(
      (segment, index) =>
        `${index + 1}\n${cueTime(segment.startMs, ",")} --> ${cueTime(segment.endMs, ",")}\n` +
        `${exportLabel(segment, labels)}: ${oneLine(displayText(segment))}\n`,
    )
    .join("\n");
}

/** WebVTT: the speaker as a voice span (`<v Me>`), so players can style or show it. */
export function toVtt(segments: readonly ReplaySegment[], labels?: SpeakerLabels): string {
  const cues = segments.map(
    (segment) =>
      `${cueTime(segment.startMs, ".")} --> ${cueTime(segment.endMs, ".")}\n` +
      `<v ${escapeVtt(exportLabel(segment, labels))}>${escapeVtt(oneLine(displayText(segment)))}\n`,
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
