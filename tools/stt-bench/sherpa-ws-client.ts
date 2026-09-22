/**
 * A `TranscriptionPort` over sherpa-onnx's offline websocket server — the
 * shape a real integration would take, written here first so the spike can
 * answer "can this be wired into the app?" with running code rather than an
 * opinion.
 *
 * Why a websocket server at all: `sherpa-onnx-node` (the N-API addon) throws
 * "External buffers are not allowed" inside Electron 44.1.1, so the engine
 * cannot live in the main process. The prebuilt release ships
 * `sherpa-onnx-offline-websocket-server`, which is the same child-process
 * shape `whisper-server` already has (`whisper-process.ts`).
 *
 * Wire format, from sherpa-onnx's own Python client
 * (`offline-websocket-client-decode-files-sequential.py`): per utterance,
 * 4 bytes little-endian sample rate, 4 bytes little-endian payload length in
 * bytes, then float32 samples — split into frames of at most 10240 bytes. The
 * server answers with one text message per utterance.
 *
 * Two behaviours this had to handle, both found by testing rather than by
 * reading: the server **exits** on a malformed payload (an integration must
 * treat that like whisper-server's own unexpected exit), and one connection
 * handles one utterance at a time, so a connection is opened per segment here.
 */

const MAX_FRAME_BYTES = 10240;

export interface SherpaResult {
  text: string;
  /** Per-token log probabilities — the confidence signal `no_speech_prob` never gave us (D25). */
  tokenLogProbs: number[];
  timestamps: number[];
}

export interface SherpaClientOptions {
  url: string;
  /** Rejects rather than hanging when the engine dies mid-utterance. */
  timeoutMs?: number;
}

export function encodeUtterance(samples: Float32Array, sampleRate: number): Uint8Array {
  const payload = new Uint8Array(8 + samples.byteLength);
  const view = new DataView(payload.buffer);
  view.setInt32(0, sampleRate, true);
  view.setInt32(4, samples.byteLength, true);
  payload.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), 8);
  return payload;
}

export function frameUtterance(payload: Uint8Array): Uint8Array[] {
  const frames: Uint8Array[] = [];
  for (let offset = 0; offset < payload.length; offset += MAX_FRAME_BYTES) {
    frames.push(payload.subarray(offset, Math.min(offset + MAX_FRAME_BYTES, payload.length)));
  }
  return frames;
}

export function parseSherpaResult(raw: string): SherpaResult {
  const body = JSON.parse(raw) as {
    text?: unknown;
    ys_log_probs?: unknown;
    timestamps?: unknown;
  };
  const numbers = (value: unknown): number[] =>
    Array.isArray(value) ? value.filter((n): n is number => typeof n === "number") : [];
  return {
    text: typeof body.text === "string" ? body.text.trim() : "",
    tokenLogProbs: numbers(body.ys_log_probs),
    timestamps: numbers(body.timestamps),
  };
}

export async function transcribeSamples(
  samples: Float32Array,
  sampleRate: number,
  options: SherpaClientOptions,
): Promise<SherpaResult> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const socket = new WebSocket(options.url);
  socket.binaryType = "arraybuffer";
  try {
    return await new Promise<SherpaResult>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("sherpa: timed out")), timeoutMs);
      const finish = (run: () => void): void => {
        clearTimeout(timer);
        run();
      };
      socket.onopen = () => {
        for (const frame of frameUtterance(encodeUtterance(samples, sampleRate))) {
          socket.send(frame.slice().buffer);
        }
      };
      socket.onmessage = (event) => {
        finish(() => resolve(parseSherpaResult(String(event.data))));
      };
      // The server closes the connection when it dies; without this the
      // caller would wait for the timeout on every failed utterance.
      socket.onclose = () => finish(() => reject(new Error("sherpa: connection closed")));
      socket.onerror = () => finish(() => reject(new Error("sherpa: socket error")));
    });
  } finally {
    socket.close();
  }
}
