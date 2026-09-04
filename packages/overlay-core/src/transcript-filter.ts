/**
 * Hallucination filtering — D25: drop segments the model flags as non-speech
 * (`no_speech_prob >= 0.6`), segments that are nothing but a bracketed/
 * parenthesised/asterisked non-speech tag, and known junk phrases. The
 * threshold and the *category* of junk patterns are carried from D25's
 * documented prose and `09-reimplementation-reference.md` §3's own table — a
 * permitted input (docs/adr/0002-clean-room-policy.md rule 2): both are this
 * project's own specification/decision record, not upstream source
 * expression. `transcript-filter.js` itself was never opened.
 *
 * What this deliberately does NOT do, per D25's own "considered and not
 * done" list: it does not drop on low language-detection confidence, and it
 * does not pin the session language — both were left for real-session
 * evidence in the prior implementation, and neither is second-guessed here.
 */

export interface TranscriptFilterConfig {
  /** D25: segments the model itself flags this unconfident about being speech at all are dropped. */
  noSpeechProbThreshold: number;
  /** Exact junk phrases (case-insensitive, trailing punctuation ignored) dropped regardless of no_speech_prob. */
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
  noSpeechProbThreshold: 0.6,
  junkPhrases: DEFAULT_JUNK_PHRASES,
};

export interface TranscriptSegment {
  text: string;
  /** A future transcription engine's own confidence that this segment is not speech at all. Optional — this module works even without it. */
  noSpeechProb?: number;
}

export type HallucinationFilterReason = "no-speech-prob" | "bracketed-tag" | "junk-phrase";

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

export function filterHallucination(
  segment: TranscriptSegment,
  config: TranscriptFilterConfig = DEFAULT_TRANSCRIPT_FILTER_CONFIG,
): TranscriptFilterResult {
  if (segment.noSpeechProb !== undefined && segment.noSpeechProb >= config.noSpeechProbThreshold) {
    return { keep: false, reason: "no-speech-prob" };
  }
  if (isBracketedNonSpeechTag(segment.text)) {
    return { keep: false, reason: "bracketed-tag" };
  }
  if (isKnownJunkPhrase(segment.text, config.junkPhrases)) {
    return { keep: false, reason: "junk-phrase" };
  }
  return { keep: true };
}
