import {
  DEFAULT_ECHO_FILTER_CONFIG,
  detectEcho,
  flagEcho,
  type EchoCandidateTurn,
  type EchoFilterConfig,
} from "./echo-filter";
import type { SpeechEvent } from "./session-context";
import {
  DEFAULT_TRANSCRIPT_FILTER_CONFIG,
  filterHallucination,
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
}

/**
 * One transcribed segment → at most one durable `speech` event (spec §6):
 * D25 hallucination filtering per Whisper segment, D6 channel labelling,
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
    .filter(
      (segment) =>
        filterHallucination(
          { text: segment.text, noSpeechProb: segment.noSpeechProb },
          transcriptFilter,
        ).keep,
    )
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
  return result.isEcho ? flagEcho(event, result) : event;
}
