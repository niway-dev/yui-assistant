import type {
  TranscriptionPort,
  TranscriptionResponse,
} from "@invisible-assistant/overlay-core/transcription-port";
import { TRANSCRIPTION_LANGUAGE } from "@shared/types";

/**
 * The one concrete `TranscriptionPort` in this build (spec §3): a direct
 * multipart POST to whisper-server's `/inference`. The language is always
 * sent explicitly, locked to English — see `TRANSCRIPTION_LANGUAGE` in
 * `src/shared/types/ai.ts` for why and for the single source of truth shared
 * with Home's "Spoken language" select. `verbose_json` is what carries
 * `no_speech_prob` (D25).
 */

export function createWhisperServerTranscription(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): TranscriptionPort {
  return {
    async transcribe(wavBytes, signal) {
      const form = new FormData();
      form.append(
        "file",
        new Blob([wavBytes.slice().buffer], { type: "audio/wav" }),
        "segment.wav",
      );
      form.append("response_format", "verbose_json");
      form.append("temperature", "0");
      form.append("language", TRANSCRIPTION_LANGUAGE);
      const response = await fetchImpl(`${baseUrl}/inference`, {
        method: "POST",
        body: form,
        signal,
      });
      if (response.status !== 200) {
        // Drop the body before throwing: an unread stream stays open in undici
        // and raises `ERR_INVALID_STATE` when the socket is later torn down,
        // as an unhandled rejection far from this call.
        try {
          await response.body?.cancel();
        } catch {
          /* already consumed, locked, or torn down */
        }
        throw new Error(`whisper-server /inference returned ${response.status}`);
      }
      let parsed: unknown;
      try {
        parsed = await response.json();
      } catch {
        throw new Error("whisper-server /inference returned invalid JSON");
      }
      return toResponse(parsed);
    },
  };
}

function toResponse(raw: unknown): TranscriptionResponse {
  if (typeof raw !== "object" || raw === null)
    throw new Error("whisper-server /inference: unexpected JSON shape");
  const record = raw as Record<string, unknown>;
  const text = typeof record["text"] === "string" ? record["text"].trim() : "";
  const language = typeof record["language"] === "string" ? record["language"] : undefined;
  const rawSegments = Array.isArray(record["segments"]) ? record["segments"] : null;
  const segments = rawSegments
    ? rawSegments.flatMap((segment) => {
        if (typeof segment !== "object" || segment === null) return [];
        const s = segment as Record<string, unknown>;
        const segmentText = typeof s["text"] === "string" ? s["text"].trim() : "";
        const prob = typeof s["no_speech_prob"] === "number" ? s["no_speech_prob"] : undefined;
        // No `meanTokenLogProb`: whisper-server reports no per-token
        // confidence, and absent is "no opinion" (`transcription-port.ts`).
        return [{ text: segmentText, noSpeechProb: prob, meanTokenLogProb: undefined }];
      })
    : [{ text, noSpeechProb: undefined, meanTokenLogProb: undefined }];
  return { text, segments, language };
}
