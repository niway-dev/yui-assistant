/**
 * The transcription port (spec §3). Product-owned, no SDK types — the same
 * role `provider-port.ts` plays for reasoning.
 *
 * `meanTokenLogProb` is the engine's "is this speech at all" signal, D25's
 * filter input: Parakeet reports a log probability per emitted token, and the
 * mean over a segment separates invented text from real speech (ADR-0023). It
 * is not an accuracy score — a confidently wrong word scores high — and must
 * not be renamed to look like one. Absent means the engine offers no opinion,
 * never zero: zero would read as perfect certainty.
 *
 * Whisper's `no_speech_prob` used to sit beside it. It was measured inert and
 * no remaining engine produces it (ADR-0025), so it is gone rather than
 * carried as a permanently-`undefined` field.
 */
export interface TranscriptionSegmentResult {
  text: string;
  meanTokenLogProb: number | undefined;
  /**
   * The segment's words with their times, in ms from the start of the audio
   * that was submitted. Absent when the engine reported no per-token times.
   * `logProb` is the mean of the word's own token log probabilities, when
   * the engine sent them.
   */
  words?: TranscribedWord[];
}

export interface TranscribedWord {
  text: string;
  startMs: number;
  endMs: number;
  logProb?: number;
}

export interface TranscriptionResponse {
  text: string;
  segments: TranscriptionSegmentResult[];
  language: string | undefined;
}

export interface TranscriptionPort {
  /** `wavBytes` is always 16 kHz mono 16-bit (`wav.ts`). Aborting the signal must stop the request; a rejection is a transcription failure the caller counts. */
  transcribe(wavBytes: Uint8Array, signal?: AbortSignal): Promise<TranscriptionResponse>;
}
