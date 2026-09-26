/**
 * The transcription port (spec §3). Product-owned, no SDK types — the same
 * role `provider-port.ts` plays for reasoning. `noSpeechProb` is Whisper's
 * own "this is not speech" probability, D25's filter input; it is never a
 * transcription-accuracy score and must not be renamed to look like one.
 *
 * `meanTokenLogProb` is the other engine's answer to the same question, and it
 * is not interchangeable with the first: Parakeet reports a log probability per
 * emitted token, and the mean over a segment separates invented text from real
 * speech where Whisper's `no_speech_prob` does not. Also not an accuracy score
 * — a confidently wrong word scores high. Absent means the engine offers no
 * opinion, never zero: zero would read as perfect certainty.
 */
export interface TranscriptionSegmentResult {
  text: string;
  noSpeechProb: number | undefined;
  meanTokenLogProb: number | undefined;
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
