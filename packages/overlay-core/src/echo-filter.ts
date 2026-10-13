/**
 * Echo detection — D23: a microphone turn that closely matches something the
 * system channel transcribed recently is *flagged*, never deleted. The
 * parameters below (similarity threshold, time window, minimum-word floor,
 * and the Dice-coefficient measure itself) are carried from D23's documented
 * prose in `03-decisions.md` — a permitted input under
 * docs/adr/0002-clean-room-policy.md rule 2 (this project's own decision
 * record, not upstream source expression). The *code* implementing them is
 * written fresh; `echo-filter.js` itself was never opened.
 */

import type { Speaker, SpeechEvent } from "./session-context";

export interface EchoFilterConfig {
  /** Dice-coefficient similarity a candidate turn must reach against a recent other-channel turn to be flagged (D23: 0.85). */
  similarityThreshold: number;
  /** How far back, in milliseconds, to look for a matching other-channel turn (D23: 15 s). */
  windowMs: number;
  /** Turns shorter than this many words are never flagged — too little signal to tell an echo from a short, genuine reply (D23: 5). */
  minWordCount: number;
  /**
   * How much *later* than the candidate an other-channel turn may start and
   * still be compared. The channels' onsets differ by pre-roll and room
   * noise, so a mic echo can open slightly before the system turn it copies
   * (spec 2026-10-13, P11: 1.5 s).
   */
  futureToleranceMs: number;
}

export const DEFAULT_ECHO_FILTER_CONFIG: EchoFilterConfig = {
  similarityThreshold: 0.85,
  windowMs: 15_000,
  minWordCount: 5,
  futureToleranceMs: 1_500,
};

export interface EchoCandidateTurn {
  t: number;
  speaker: Speaker;
  text: string;
}

export interface EchoDetectionResult {
  isEcho: boolean;
  /** The best-matching other-channel turn, when one was found at all (even if below threshold). */
  matchedAgainst?: EchoCandidateTurn;
  /** The best similarity score found, 0 if no candidate other-channel turn was even in range. */
  similarity: number;
}

const WORD_PATTERN = /[\p{L}\p{N}']+/gu;

export function tokenize(text: string): string[] {
  return text.toLowerCase().match(WORD_PATTERN) ?? [];
}

function multisetCounts(words: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const word of words) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

/**
 * Dice coefficient over word multisets: `2 * |intersection| / (|a| + |b|)`.
 * Chosen (per D23) over intersection-over-smaller specifically because the
 * latter scores a subset as a perfect match — which is exactly the ordinary
 * "repeating a question back" case (D23) that must NOT be flagged.
 */
export function diceCoefficient(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const countsA = multisetCounts(a);
  const countsB = multisetCounts(b);
  let intersection = 0;
  for (const [word, countA] of countsA) {
    const countB = countsB.get(word) ?? 0;
    intersection += Math.min(countA, countB);
  }
  return (2 * intersection) / (a.length + b.length);
}

/**
 * Checks one candidate turn (typically a mic/`me` turn) against recent
 * other-channel turns (typically system/`them`). Looks only *backward* in
 * time — "matches something the system channel transcribed in the last 15s"
 * (D23) — a system turn that happens later than the candidate never counts.
 */
export function detectEcho(
  candidate: EchoCandidateTurn,
  recentOtherChannelTurns: readonly EchoCandidateTurn[],
  config: EchoFilterConfig = DEFAULT_ECHO_FILTER_CONFIG,
): EchoDetectionResult {
  const candidateWords = tokenize(candidate.text);
  if (candidateWords.length < config.minWordCount) {
    return { isEcho: false, similarity: 0 };
  }

  let best: { turn: EchoCandidateTurn; similarity: number } | null = null;
  for (const other of recentOtherChannelTurns) {
    const delta = candidate.t - other.t;
    if (delta < -config.futureToleranceMs || delta > config.windowMs) continue;

    const otherWords = tokenize(other.text);
    if (otherWords.length < config.minWordCount) continue;

    const similarity = diceCoefficient(candidateWords, otherWords);
    if (!best || similarity > best.similarity) {
      best = { turn: other, similarity };
    }
  }

  if (best && best.similarity >= config.similarityThreshold) {
    return { isEcho: true, matchedAgainst: best.turn, similarity: best.similarity };
  }
  return { isEcho: false, similarity: best?.similarity ?? 0 };
}

/** Flags per D23 — returns a new event with `echo: true` set; never mutates, never deletes. */
export function flagEcho(event: SpeechEvent, result: EchoDetectionResult): SpeechEvent {
  return result.isEcho ? { ...event, echo: true } : event;
}

/**
 * "The flagged turn is kept out of what the model reads" (D23) — a small
 * projection over speech events for that model-facing view. The raw event
 * log itself is never filtered this way (N7: raw events are the durable
 * truth) — this is only for assembling what gets sent to the model.
 */
export function excludeFlaggedEcho(events: readonly SpeechEvent[]): SpeechEvent[] {
  return events.filter((event) => event.echo !== true);
}
