import type {
  TranscriptionPort,
  TranscriptionResponse,
} from "@invisible-assistant/overlay-core/transcription-port";

/**
 * The `TranscriptionPort` for sherpa-onnx's offline websocket server — what
 * a session transcribes through when it chose Parakeet (ADR-0017).
 *
 * Wire format, taken from sherpa-onnx's own Python client: per utterance,
 * 4 bytes little-endian sample rate, 4 bytes little-endian payload length in
 * bytes, then float32 samples, sent in frames of at most 10 KiB. The server
 * replies with one JSON text message per utterance. One connection carries one
 * utterance, so a connection is opened per segment — the service already
 * transcribes one segment at a time (`transcription-service.ts`).
 *
 * `noSpeechProb` stays `undefined`: this engine has no such field, and D25's
 * filter treats an absent value as "no opinion" rather than as zero. What it
 * has instead is `ys_log_probs`, a log probability per emitted token. Its mean
 * is the signal D25 wanted and never got from whisper-server, and it is what
 * `meanTokenLogProb` carries to the filter (ADR-0023).
 */

const MAX_FRAME_BYTES = 10_240;

/** Reads 16 kHz mono 16-bit WAV — exactly what `encodeWav16` produces, which is all this port is ever given. */
export function decodeWav16(wavBytes: Uint8Array): { sampleRate: number; samples: Float32Array } {
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const ascii = (offset: number): string =>
    String.fromCharCode(...wavBytes.subarray(offset, offset + 4));
  if (ascii(0) !== "RIFF" || ascii(8) !== "WAVE")
    throw new Error("sherpa: not a RIFF/WAVE payload");
  let sampleRate = 0;
  let offset = 12;
  while (offset + 8 <= wavBytes.byteLength) {
    const id = ascii(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt ") sampleRate = view.getUint32(body + 4, true);
    else if (id === "data") {
      const count = Math.floor(size / 2);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i += 1) samples[i] = view.getInt16(body + i * 2, true) / 32768;
      return { sampleRate, samples };
    }
    offset = body + size + (size % 2);
  }
  throw new Error("sherpa: WAV payload has no data chunk");
}

export function encodeUtterance(samples: Float32Array, sampleRate: number): Uint8Array {
  const payload = new Uint8Array(8 + samples.byteLength);
  const view = new DataView(payload.buffer);
  view.setInt32(0, sampleRate, true);
  view.setInt32(4, samples.byteLength, true);
  payload.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), 8);
  return payload;
}

/**
 * The mean of `ys_log_probs`, or `undefined` when the server sent nothing
 * usable. Every token counts, punctuation included, because that is how the
 * threshold in `transcript-filter.ts` was measured — the two only mean
 * something together.
 *
 * A non-finite entry voids the whole mean rather than being skipped: one
 * `-Infinity` among real numbers would drag an average to nonsense, and a
 * confidence that cannot be computed must read as "no opinion", never as a
 * low score that drops real speech.
 */
export function meanTokenLogProb(raw: unknown): number | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  let total = 0;
  for (const entry of raw) {
    if (typeof entry !== "number" || !Number.isFinite(entry)) return undefined;
    total += entry;
  }
  return total / raw.length;
}

export function parseSherpaResult(raw: string): TranscriptionResponse {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new Error("sherpa: server returned invalid JSON");
  }
  if (typeof body !== "object" || body === null) throw new Error("sherpa: unexpected JSON shape");
  const text =
    typeof (body as { text?: unknown }).text === "string"
      ? (body as { text: string }).text.trim()
      : "";
  const confidence = meanTokenLogProb((body as { ys_log_probs?: unknown }).ys_log_probs);
  return {
    text,
    // One segment per utterance: this engine returns a single decoded result,
    // not whisper's list, so inventing segment boundaries here would be a lie.
    segments: text ? [{ text, noSpeechProb: undefined, meanTokenLogProb: confidence }] : [],
    language: undefined,
  };
}

export function createSherpaTranscription(baseUrl: string): TranscriptionPort {
  return {
    async transcribe(wavBytes, signal) {
      const { sampleRate, samples } = decodeWav16(wavBytes);
      const payload = encodeUtterance(samples, sampleRate);
      const socket = new WebSocket(baseUrl);
      socket.binaryType = "arraybuffer";
      try {
        return await new Promise<TranscriptionResponse>((resolve, reject) => {
          const abort = (): void => {
            socket.close();
            reject(new Error("sherpa: aborted"));
          };
          if (signal?.aborted) return abort();
          signal?.addEventListener("abort", abort, { once: true });
          socket.onopen = () => {
            for (let offset = 0; offset < payload.length; offset += MAX_FRAME_BYTES) {
              const end = Math.min(offset + MAX_FRAME_BYTES, payload.length);
              socket.send(payload.subarray(offset, end).slice().buffer);
            }
          };
          socket.onmessage = (event) => {
            try {
              resolve(parseSherpaResult(String(event.data)));
            } catch (error) {
              reject(error instanceof Error ? error : new Error(String(error)));
            }
          };
          // The server exits on a malformed payload instead of answering, so a
          // close before a message is a failure, not an ordinary end.
          socket.onclose = () => reject(new Error("sherpa: connection closed before a result"));
          socket.onerror = () => reject(new Error("sherpa: websocket error"));
        });
      } finally {
        socket.close();
      }
    },
  };
}
