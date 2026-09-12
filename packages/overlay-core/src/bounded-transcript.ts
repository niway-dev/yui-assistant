/**
 * The bounded conversation window every live-call request sends (spec
 * 2026-09-11 §4.3). Replaces the unbounded transcript the first live test
 * found growing with every minute of a call. Pure: no clock, no I/O.
 */
import { isSpeechEvent, type SessionEvent, type Speaker } from "./session-context";

export interface TranscriptTurn {
  speaker: Speaker;
  text: string;
  startMs: number;
  endMs: number;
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

export function formatClock(epochMs: number): string {
  const d = new Date(epochMs);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function mergeTurns(
  events: readonly SessionEvent[],
  cutoffMs: number | null,
): TranscriptTurn[] {
  const speech = [...events]
    .sort((a, b) => a.t - b.t)
    .filter(isSpeechEvent)
    .filter((event) => !event.echo)
    .filter((event) => cutoffMs === null || event.t <= cutoffMs);
  const turns: TranscriptTurn[] = [];
  for (const event of speech) {
    const last = turns[turns.length - 1];
    if (last && last.speaker === event.speaker) {
      last.text = `${last.text} ${event.text}`.trim();
      last.endMs = Math.max(last.endMs, event.t);
    } else {
      turns.push({ speaker: event.speaker, text: event.text, startMs: event.t, endMs: event.t });
    }
  }
  return turns;
}

function renderTurns(turns: readonly TranscriptTurn[], focusTurns: number): string {
  const lines: string[] = [];
  const focusStart = focusTurns > 0 ? Math.max(0, turns.length - focusTurns) : turns.length;
  turns.forEach((turn, index) => {
    if (index === focusStart && focusTurns > 0 && turns.length > 0) lines.push(FOCUS_MARKER);
    lines.push(`${turn.speaker}: ${turn.text}`);
  });
  return lines.join("\n");
}

export function buildBoundedTranscript(
  events: readonly SessionEvent[],
  options: BoundedTranscriptOptions,
): BoundedTranscript {
  const checkpoint = options.checkpoint ?? null;
  let turns = mergeTurns(events, options.cutoffMs);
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
