/**
 * The bounded conversation window every live-call request sends (spec
 * 2026-09-11 §4.3). Replaces the unbounded transcript the first live test
 * found growing with every minute of a call. Pure: no clock, no I/O.
 */
import {
  gapSeconds,
  gapSpeaker,
  isGapEvent,
  isSpeechEvent,
  type SessionEvent,
  type Speaker,
  type VoiceId,
} from "./session-context";
import {
  formatSpeakerPromptLabel,
  resolveSessionSpeakers,
  type ResolvedVoice,
  type SessionSpeakers,
} from "./speakers";

export interface TranscriptTurn {
  speaker: Speaker;
  /** Canonical voice id resolved for this turn, or `null` for an unattributed segment on a multi-voice channel. */
  voiceId?: VoiceId | null;
  /** Resolved speaker name, number and palette for this turn. */
  resolvedSpeaker?: ResolvedVoice;
  text: string;
  startMs: number;
  endMs: number;
  /**
   * A transcript gap (ADR-0037): audio that was captured, or should have
   * been, and never transcribed. Rendered as one line in turn order —
   * `text` is that line — so the model sees the hole instead of reading
   * across it.
   */
  gap?: true;
}

export interface TranscriptCheckpoint {
  /** A completed manual Recap's markdown. */
  text: string;
  /** Speech ending at or before this instant is already inside `text`. */
  coverageEndMs: number;
}

export interface BoundedTranscriptOptions {
  cutoffMs: number | null;
  windowMs: number;
  maxTurns: number;
  maxChars: number;
  focusTurns: number;
  checkpoint?: TranscriptCheckpoint | null;
  speakers?: SessionSpeakers | null;
}

export const BOUNDED_TRANSCRIPT_DEFAULTS: Omit<
  BoundedTranscriptOptions,
  "cutoffMs" | "checkpoint"
> = {
  windowMs: 15 * 60_000,
  maxTurns: 40,
  maxChars: 16_000,
  focusTurns: 3,
};

export interface BoundedTranscript {
  text: string;
  includedTurns: number;
  omittedTurns: number;
  coverageStartMs: number | null;
}

export const EMPTY_TRANSCRIPT_PLACEHOLDER = "(nothing captured yet in this session)";
export const FOCUS_MARKER = "--- most recent ---";
/** Same-speaker events further apart than this are separate turns (spec 2026-10-13, P13). */
export const SAME_SPEAKER_TURN_GAP_MS = 30_000;
/**
 * Prefixed to a single turn's text when it alone exceeds `maxChars` and the
 * char-trim loop below has nothing left to drop a whole turn of (`turns.length`
 * is already 1). The trim loop only removes whole turns, so one uninterrupted
 * speaker producing more text than the budget would otherwise escape it
 * entirely. This marker plays the same role as the `(earlier conversation
 * omitted: ...)` line above the turns, but inside a single turn's own text,
 * cutting from the FRONT and keeping the tail — the most recent words are the
 * ones that matter in a live call.
 */
export const TURN_TRUNCATION_MARKER = "(earlier words in this turn omitted) ";

export function formatClock(epochMs: number): string {
  const d = new Date(epochMs);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function mergeTurns(
  events: readonly SessionEvent[],
  cutoffMs: number | null,
  speakers?: SessionSpeakers | null,
): TranscriptTurn[] {
  const resolved = resolveSessionSpeakers(events, speakers);
  const timeline = [...events]
    .sort((a, b) => a.t - b.t)
    .filter((event) => isGapEvent(event) || (isSpeechEvent(event) && !event.echo))
    .filter((event) => cutoffMs === null || event.t <= cutoffMs);
  const turns: TranscriptTurn[] = [];
  for (const event of timeline) {
    if (isGapEvent(event)) {
      const speaker = gapSpeaker(event);
      turns.push({
        speaker,
        text: `[gap: ${gapSeconds(event)} s of ${speaker} not transcribed]`,
        startMs: event.t,
        endMs: event.t + event.durationMs,
        gap: true,
      });
      continue;
    }
    if (!isSpeechEvent(event)) continue;
    const voice = resolved.voiceOf(event);
    const last = turns[turns.length - 1];
    // A turn ends where its audio ends (`t + durationMs`), not where its last
    // event starts: the checkpoint and window filters compare against it.
    const endMs = event.t + (event.durationMs ?? 0);
    // A long pause is a new turn even for the same speaker, so the model does
    // not read two things said minutes apart as one sentence.
    const resumesTurn =
      last !== undefined &&
      !last.gap &&
      last.speaker === event.speaker &&
      last.voiceId === voice.voiceId &&
      event.t - last.endMs <= SAME_SPEAKER_TURN_GAP_MS;
    if (last && resumesTurn) {
      last.text = `${last.text} ${event.text}`.trim();
      last.endMs = Math.max(last.endMs, endMs);
    } else {
      turns.push({
        speaker: event.speaker,
        voiceId: voice.voiceId,
        resolvedSpeaker: voice,
        text: event.text,
        startMs: event.t,
        endMs,
      });
    }
  }
  return turns;
}

function renderTurns(turns: readonly TranscriptTurn[], focusTurns: number): string {
  const lines: string[] = [];
  const focusStart = focusTurns > 0 ? Math.max(0, turns.length - focusTurns) : turns.length;
  turns.forEach((turn, index) => {
    if (index === focusStart && focusTurns > 0 && turns.length > 0) lines.push(FOCUS_MARKER);
    const label = turn.resolvedSpeaker
      ? formatSpeakerPromptLabel(turn.resolvedSpeaker)
      : turn.speaker;
    lines.push(turn.gap ? turn.text : `${label}: ${turn.text}`);
  });
  return lines.join("\n");
}

export function buildBoundedTranscript(
  events: readonly SessionEvent[],
  options: BoundedTranscriptOptions,
): BoundedTranscript {
  const checkpoint = options.checkpoint ?? null;
  let turns = mergeTurns(events, options.cutoffMs, options.speakers);
  if (checkpoint) turns = turns.filter((turn) => turn.endMs > checkpoint.coverageEndMs);
  const total = turns.length;

  if (total > 0) {
    const lastEnd = turns[total - 1]!.endMs;
    turns = turns.filter((turn) => turn.endMs >= lastEnd - options.windowMs);
  }
  if (turns.length > options.maxTurns) turns = turns.slice(turns.length - options.maxTurns);
  while (turns.length > 1 && renderTurns(turns, options.focusTurns).length > options.maxChars) {
    turns = turns.slice(1);
  }

  // The loop above only drops whole turns, so a single uninterrupted speaker
  // producing more text than `maxChars` survives it unbounded (turns.length
  // stays 1, the loop's guard never fires). Truncate that lone turn's text
  // from the front instead — this is a data-loss guard, not a turn-count one,
  // so `omittedTurns` (below) is correctly still 0: no whole turn was
  // dropped.
  if (turns.length === 1) {
    const rendered = renderTurns(turns, options.focusTurns);
    if (rendered.length > options.maxChars) {
      const turn = turns[0]!;
      const overhead = rendered.length - turn.text.length;
      const budgetForText = Math.max(
        0,
        options.maxChars - overhead - TURN_TRUNCATION_MARKER.length,
      );
      const truncatedText =
        TURN_TRUNCATION_MARKER + turn.text.slice(turn.text.length - budgetForText);
      turns = [{ ...turn, text: truncatedText }];
    }
  }

  const omittedTurns = total - turns.length;
  const sections: string[] = [];
  if (checkpoint) {
    sections.push(
      `## Earlier conversation (recap up to ${formatClock(checkpoint.coverageEndMs)})\n${checkpoint.text.trim()}`,
    );
  }
  if (turns.length === 0) {
    if (!checkpoint) {
      return {
        text: EMPTY_TRANSCRIPT_PLACEHOLDER,
        includedTurns: 0,
        omittedTurns,
        coverageStartMs: null,
      };
    }
    return { text: sections.join("\n\n"), includedTurns: 0, omittedTurns, coverageStartMs: null };
  }
  const body: string[] = [];
  if (omittedTurns > 0) {
    body.push(
      `(earlier conversation omitted: ${omittedTurns} turns before ${formatClock(turns[0]!.startMs)})`,
    );
  }
  body.push(renderTurns(turns, options.focusTurns));
  sections.push(body.join("\n"));
  return {
    text: sections.join("\n\n"),
    includedTurns: turns.length,
    omittedTurns,
    coverageStartMs: turns[0]!.startMs,
  };
}
