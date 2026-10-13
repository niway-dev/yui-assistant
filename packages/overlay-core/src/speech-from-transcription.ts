import {
  DEFAULT_ECHO_FILTER_CONFIG,
  detectEcho,
  flagEcho,
  tokenize,
  type EchoCandidateTurn,
  type EchoFilterConfig,
} from "./echo-filter";
import type { SpeechEvent } from "./session-context";
import {
  DEFAULT_TRANSCRIPT_FILTER_CONFIG,
  filterHallucination,
  type HallucinationFilterReason,
  type TranscriptFilterConfig,
} from "./transcript-filter";
import type { TranscriptionResponse } from "./transcription-port";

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
    .map((segment) => segment.text.trim())
    .filter((text) => text.length > 0);
  if (kept.length === 0) return null;

  const event: SpeechEvent = {
    t: input.startedAt,
    kind: "speech",
    speaker: input.channel === "mic" ? "me" : "them",
    text: kept.join(" "),
    durationMs: Math.max(0, input.closedAt - input.startedAt),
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
