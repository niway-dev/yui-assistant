/**
 * The transcription port (spec §3). Product-owned, no SDK types — the same
 * role `provider-port.ts` plays for reasoning. `noSpeechProb` is Whisper's
 * own "this is not speech" probability, D25's filter input; it is never a
 * transcription-accuracy score and must not be renamed to look like one.
 */
export interface TranscriptionSegmentResult {
  text: string;
  noSpeechProb: number | undefined;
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
