/**
 * Hallucination filtering — D25: drop segments the engine itself is
 * unconfident about, segments that are nothing but a bracketed/
 * parenthesised/asterisked non-speech tag, and known junk phrases. The
 * *category* of junk patterns is carried from D25's documented prose and
 * `09-reimplementation-reference.md` §3's own table — a permitted input
 * (docs/adr/0002-clean-room-policy.md rule 2): both are this project's own
 * specification/decision record, not upstream source expression.
 * `transcript-filter.js` itself was never opened.
 *
 * D25's original engine signal was Whisper's `no_speech_prob >= 0.6`. That
 * branch was measured inert (whisper-server v1.9.2 reports ~1e-10 for silence
 * and real speech alike — `docs/learning/2026-09-21-transcription-quality-baseline.md`
 * §4) and was removed on 2026-10-07 once Whisper itself was gone (ADR-0025):
 * no engine in the app produces the field. The engine signal today is
 * Parakeet's per-token confidence (ADR-0023), below.
 *
 * What this deliberately does NOT do, per D25's own "considered and not
 * done" list: it does not drop on low language-detection confidence, and it
 * does not pin the session language — both were left for real-session
 * evidence in the prior implementation, and neither is second-guessed here.
 */

export interface TranscriptFilterConfig {
  /**
   * The engine's own confidence signal (ADR-0023): the mean `ys_log_probs`
   * over the segment's tokens. Segments **below** this value are dropped —
   * the number is negative, so lower is less confident.
   *
   * **Measured on n=12** (`docs/learning/2026-09-22-streaming-stt-spike.md`
   * §"Per-token confidence"): everything the engine invented from silence,
   * typing, knocks and breath scored -0.474 or below; every real utterance,
   * including a quiet "Yeah.", scored -0.091 or above. -0.3 sits in that gap
   * with roughly 3× headroom on each side.
   *
   * Twelve clips is a promising lever, not a tuned constant. The mean is taken
   * over **every** token including punctuation, which is how those numbers were
   * measured — changing that changes what this threshold means, so do both
   * together or neither.
   */
  meanTokenLogProbThreshold: number;
  /** Exact junk phrases (case-insensitive, trailing punctuation ignored) dropped regardless of confidence. */
  junkPhrases: readonly string[];
}

/**
 * Documented examples, quoted directly in `09-reimplementation-reference.md`
 * §3's own table (`[BLANK_AUDIO]`, `(music)`, `*sniff*`, "Thank you for
 * watching") — a permitted input, not source code — plus a small set of
 * self-authored phrases in the same documented category ("common
 * hallucinated phrases"), the kind of junk widely observed from Whisper-
 * family models when fed silence or music. Freely extendable; this is a
 * starting list, not a closed one.
 */
export const DEFAULT_JUNK_PHRASES: readonly string[] = [
  "thank you for watching",
  "thanks for watching",
  "thank you for watching!",
  "please subscribe",
  "please subscribe to my channel",
  "like and subscribe",
  "subscribe to my channel",
  "see you in the next video",
  "don't forget to subscribe",
];

export const DEFAULT_TRANSCRIPT_FILTER_CONFIG: TranscriptFilterConfig = {
  meanTokenLogProbThreshold: -0.3,
  junkPhrases: DEFAULT_JUNK_PHRASES,
};

export interface TranscriptSegment {
  text: string;
  /** Mean per-token log probability, where the engine reports one. Optional, and absent is "no opinion" — never treated as 0. */
  meanTokenLogProb?: number;
}

export type HallucinationFilterReason = "low-token-confidence" | "bracketed-tag" | "junk-phrase";

export interface TranscriptFilterResult {
  keep: boolean;
  reason?: HallucinationFilterReason;
}

/**
 * A whole segment that is *entirely* one bracketed, parenthesised, or
 * asterisk-wrapped tag — `[BLANK_AUDIO]`, `(music)`, `*sniff*`. Deliberately
 * anchored to the full (trimmed) string so a real sentence that merely
 * contains a parenthetical aside ("He said (I think) that's fine") is never
 * caught by this.
 */
const BRACKETED_TAG_PATTERN = /^(\[[^[\]]{1,80}\]|\([^()]{1,80}\)|\*[^*]{1,80}\*)$/u;

export function isBracketedNonSpeechTag(text: string): boolean {
  return BRACKETED_TAG_PATTERN.test(text.trim());
}

function normalizePhrase(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/u, "");
}

export function isKnownJunkPhrase(
  text: string,
  junkPhrases: readonly string[] = DEFAULT_JUNK_PHRASES,
): boolean {
  const normalized = normalizePhrase(text);
  return junkPhrases.some((phrase) => normalizePhrase(phrase) === normalized);
}

/**
 * The `low-token-confidence` branch is the only one of these with measured
 * discrimination, and it fires only for an engine that reports the signal
 * (Parakeet; an engine that leaves it absent gets the text branches alone).
 */
export function filterHallucination(
  segment: TranscriptSegment,
  config: TranscriptFilterConfig = DEFAULT_TRANSCRIPT_FILTER_CONFIG,
): TranscriptFilterResult {
  // Checked before the text branches so the reason names the engine's own
  // signal rather than whichever phrase pattern happened to match too.
  if (
    segment.meanTokenLogProb !== undefined &&
    segment.meanTokenLogProb < config.meanTokenLogProbThreshold
  ) {
    return { keep: false, reason: "low-token-confidence" };
  }
  if (isBracketedNonSpeechTag(segment.text)) {
    return { keep: false, reason: "bracketed-tag" };
  }
  if (isKnownJunkPhrase(segment.text, config.junkPhrases)) {
    return { keep: false, reason: "junk-phrase" };
  }
  return { keep: true };
}
