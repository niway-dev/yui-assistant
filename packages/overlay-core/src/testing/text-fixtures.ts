/**
 * Hand-authored text fixtures for echo detection and hallucination
 * filtering — a handful of short, honestly self-written transcript pairs
 * and junk/real strings (no dependency on the old repository at all; these
 * are trivial to author from scratch). Exported under this package's
 * `./testing` subpath so both the exhaustive unit tests
 * (`echo-filter.test.ts`, `transcript-filter.test.ts`) and the benchmark
 * (`bench/echo-bench.ts`, `bench/hallucination-bench.ts`) exercise the exact
 * same examples.
 */

export interface EchoFixtureCase {
  label: string;
  /** What the system ("them") channel transcribed. */
  otherChannelText: string;
  /** What the microphone ("me") channel transcribed shortly after. */
  micText: string;
  expectedEcho: boolean;
}

export const ECHO_FIXTURES: readonly EchoFixtureCase[] = [
  {
    label: "exact duplicate leaking through an open mic",
    otherChannelText: "let's talk about the budget for next quarter",
    micText: "let's talk about the budget for next quarter",
    expectedEcho: true,
  },
  {
    label: "near duplicate — one word differs, realistic cross-channel transcription noise",
    otherChannelText: "the meeting starts at nine thirty tomorrow morning",
    micText: "the meeting starts at nine forty tomorrow morning",
    expectedEcho: true,
  },
  {
    label: "repeated question back — the case D23 exists to protect from a false positive",
    otherChannelText: "so tell me about your day, how was your day at work today",
    micText: "and how was your day",
    expectedEcho: false,
  },
  {
    label: "moderately different sentence, same topic",
    otherChannelText: "we need to finalize the proposal before friday",
    micText: "we need to review the proposal before monday",
    expectedEcho: false,
  },
  {
    label: "unrelated sentences",
    otherChannelText: "the quarterly numbers look strong this year",
    micText: "can you send me the slides after this call",
    expectedEcho: false,
  },
  {
    label: "identical but under the 5-word floor — never flagged regardless of similarity",
    otherChannelText: "thank you very much",
    micText: "thank you very much",
    expectedEcho: false,
  },
];

export interface HallucinationFixtureCase {
  label: string;
  text: string;
  /** The engine's per-token confidence (ADR-0023), where the case has one. */
  meanTokenLogProb?: number;
  expectedKeep: boolean;
}

export const HALLUCINATION_FIXTURES: readonly HallucinationFixtureCase[] = [
  { label: "documented bracketed tag", text: "[BLANK_AUDIO]", expectedKeep: false },
  { label: "documented parenthetical tag", text: "(music)", expectedKeep: false },
  { label: "documented asterisk tag", text: "*sniff*", expectedKeep: false },
  { label: "documented junk phrase", text: "Thank you for watching", expectedKeep: false },
  {
    label: "junk phrase, different case and punctuation",
    text: "PLEASE SUBSCRIBE!!!",
    expectedKeep: false,
  },
  {
    // -0.474 is the spike's quiet-noise "Okay." (streaming-stt-spike §"Per-token confidence").
    label: "low token confidence overrides otherwise real-looking text",
    text: "I think we should proceed",
    meanTokenLogProb: -0.474,
    expectedKeep: false,
  },
  {
    label: "ordinary real sentence",
    text: "Let's move on to the next agenda item",
    expectedKeep: true,
  },
  {
    label: "real sentence with a parenthetical aside, not a bracketed tag",
    text: "He said (I think) that's fine",
    expectedKeep: true,
  },
  {
    // -0.091 is the spike's quiet real "Yeah.", the least confident real utterance measured.
    label: "real sentence with measured-real token confidence",
    text: "Can you repeat that last part?",
    meanTokenLogProb: -0.091,
    expectedKeep: true,
  },
  { label: "genuine short reply, not junk", text: "Yes, that works for me", expectedKeep: true },
];
