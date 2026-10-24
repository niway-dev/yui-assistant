import {
  DEFAULT_ECHO_FILTER_CONFIG,
  detectEcho,
  flagEcho,
  tokenize,
  type EchoCandidateTurn,
  type EchoFilterConfig,
} from "./echo-filter";
import type { SpeechEvent, SpeechWord } from "./session-context";
import {
  DEFAULT_TRANSCRIPT_FILTER_CONFIG,
  filterHallucination,
  type HallucinationFilterReason,
  type TranscriptFilterConfig,
} from "./transcript-filter";
import type { TranscriptionResponse, TranscriptionSegmentResult } from "./transcription-port";

/**
 * `exp(meanTokenLogProb)`, clamped to 0..1: a log probability is at most 0 in
 * theory, but a rounding engine can send a hair above it. `undefined` stays
 * `undefined` (no opinion). Display only: the hallucination gate keeps using
 * the raw mean (ADR-0023), and this number does not feed it.
 */
export function confidenceFromMeanLogProb(mean: number | undefined): number | undefined {
  if (mean === undefined || !Number.isFinite(mean)) return undefined;
  return Math.min(1, Math.max(0, Math.exp(mean)));
}

/**
 * The confidence of a turn built from `kept` segments: the mean of their
 * means, when every one has a score; otherwise none (a partial score would
 * describe only part of the text).
 */
function turnConfidence(kept: readonly TranscriptionSegmentResult[]): number | undefined {
  if (kept.length === 0) return undefined;
  let total = 0;
  for (const segment of kept) {
    if (segment.meanTokenLogProb === undefined) return undefined;
    total += segment.meanTokenLogProb;
  }
  return confidenceFromMeanLogProb(total / kept.length);
}

/** The kept segments' words as `{w, s, e}`, whole ms from the audio start (= the event's `t`). */
function turnWords(kept: readonly TranscriptionSegmentResult[]): SpeechWord[] | undefined {
  if (!kept.every((segment) => segment.words && segment.words.length > 0)) return undefined;
  const words: SpeechWord[] = [];
  for (const segment of kept) {
    for (const word of segment.words!) {
      const s = Math.max(0, Math.round(word.startMs));
      words.push({ w: word.text, s, e: Math.max(s, Math.round(word.endMs)) });
    }
  }
  return words.length > 0 ? words : undefined;
}

export interface TranscribedSegmentInput {
  channel: "mic" | "system";
  /** Epoch ms of the audio onset (pre-roll included) — becomes `t`. */
  startedAt: number;
  /** Epoch ms of the audio end, silence excluded — `durationMs = closedAt − startedAt`. */
  closedAt: number;
  response: TranscriptionResponse;
}

export interface SpeechFromTranscriptionConfig {
  transcriptFilter?: TranscriptFilterConfig;
  echoFilter?: EchoFilterConfig;
  /**
   * Called once per dropped segment, so a drop is observable instead of silent.
   * The `low-token-confidence` threshold is calibrated on twelve clips, and a
   * threshold that eats real speech must be visible in a log rather than
   * inferred from a transcript with a hole in it. Optional, and this module
   * stays pure: it reports, it does not decide.
   */
  onDropped?: (dropped: {
    reason: HallucinationFilterReason;
    text: string;
    meanTokenLogProb: number | undefined;
  }) => void;
  /**
   * Called once per engine segment, kept or dropped, with its score. Drops
   * alone cannot show how far above the gate real speech sits, which is the
   * measurement ADR-0023 asks for before the threshold moves. Carries the
   * character count, never the text, so a caller can log it as is.
   */
  onScored?: (scored: {
    kept: boolean;
    reason: HallucinationFilterReason | null;
    chars: number;
    meanTokenLogProb: number | undefined;
  }) => void;
  /**
   * Called once per microphone turn with the echo filter's verdict and its
   * best Dice score, flagged or not — how close real speech comes to the 0.85
   * threshold is invisible otherwise (owner request). The word count, never
   * the text.
   */
  onEchoScored?: (scored: { isEcho: boolean; similarity: number; words: number }) => void;
}

/**
 * One transcribed segment → at most one durable `speech` event (spec §6):
 * D25 hallucination filtering per engine segment, D6 channel labelling,
 * audio-time `t`/`durationMs`, and D23 echo flagging for the microphone
 * only. Pure: the caller supplies the recent `them` turns.
 */
export function speechFromTranscription(
  input: TranscribedSegmentInput,
  recentThemTurns: readonly EchoCandidateTurn[],
  config: SpeechFromTranscriptionConfig = {},
): SpeechEvent | null {
  const transcriptFilter = config.transcriptFilter ?? DEFAULT_TRANSCRIPT_FILTER_CONFIG;
  const echoFilter = config.echoFilter ?? DEFAULT_ECHO_FILTER_CONFIG;

  const kept = input.response.segments
    .filter((segment) => {
      const verdict = filterHallucination(
        { text: segment.text, meanTokenLogProb: segment.meanTokenLogProb },
        transcriptFilter,
      );
      config.onScored?.({
        kept: verdict.keep,
        reason: verdict.keep ? null : (verdict.reason ?? null),
        chars: segment.text.trim().length,
        meanTokenLogProb: segment.meanTokenLogProb,
      });
      if (!verdict.keep && verdict.reason) {
        config.onDropped?.({
          reason: verdict.reason,
          text: segment.text.trim(),
          meanTokenLogProb: segment.meanTokenLogProb,
        });
      }
      return verdict.keep;
    })
    .filter((segment) => segment.text.trim().length > 0);
  if (kept.length === 0) return null;

  const confidence = turnConfidence(kept);
  const words = turnWords(kept);
  const event: SpeechEvent = {
    t: input.startedAt,
    kind: "speech",
    speaker: input.channel === "mic" ? "me" : "them",
    text: kept.map((segment) => segment.text.trim()).join(" "),
    durationMs: Math.max(0, input.closedAt - input.startedAt),
    ...(confidence !== undefined ? { confidence } : {}),
    ...(words ? { words } : {}),
  };
  if (event.speaker !== "me") return event;

  const result = detectEcho(
    { t: event.t, speaker: "me", text: event.text },
    recentThemTurns,
    echoFilter,
  );
  config.onEchoScored?.({
    isEcho: result.isEcho,
    similarity: result.similarity,
    words: tokenize(event.text).length,
  });
  return result.isEcho ? flagEcho(event, result) : event;
}
