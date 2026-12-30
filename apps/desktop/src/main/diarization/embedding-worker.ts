/**
 * Stage A speaker-embedding worker (ADR-0096).
 *
 * Runs CAM++ over onnxruntime-web WASM inside a Node `worker_threads` worker
 * so a 28 MB model load and inference never block Electron's main process.
 * The main thread sends a cropped 16 kHz PCM16 utterance and receives an
 * L2-normalized embedding (or `null` when there is no audio to embed).
 *
 * `ort.env.wasm.numThreads = 1` is intentional: a worker thread already keeps
 * main free, and a single WASM thread avoids spawning nested workers inside
 * Electron. No state is written to disk — embeddings and centroids live in
 * memory only (ADR-0096).
 */
import { parentPort, workerData } from "node:worker_threads";
import { extractKaldiFbank80 } from "@invisible-assistant/overlay-core/kaldi-fbank";
import { l2Normalize } from "@invisible-assistant/overlay-core/speaker-embedding-port";
import * as ort from "onnxruntime-web";

export interface EmbeddingWorkerData {
  modelPath: string;
}

export interface EmbeddingWorkerRequest {
  id: number;
  pcm16: Int16Array;
  sampleRate: number;
}

export type EmbeddingWorkerResponse =
  | { kind: "ready" }
  | { kind: "fatal"; error: string }
  | { id: number; ok: true; embedding: Float32Array | null }
  | { id: number; ok: false; error: string };

const CAMPP_SAMPLE_RATE = 16_000;
const CAMPP_EMBEDDING_DIMENSION = 80;

if (!parentPort) {
  throw new Error("embedding-worker: must run inside a worker thread");
}

const port = parentPort;
const data = workerData as EmbeddingWorkerData;

ort.env.wasm.numThreads = 1;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let sessionPromise: Promise<ort.InferenceSession> | null = null;

function loadSession(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    sessionPromise = ort.InferenceSession.create(data.modelPath, {
      executionProviders: ["wasm"],
    });
  }
  return sessionPromise;
}

/**
 * CAM++ consumes a Kaldi Fbank matrix, usually `[1, frames, 80]`; the input
 * shape in the model metadata tells us if this export expects `[1, 80,
 * frames]` instead, so both are handled without a hard-coded layout guess.
 */
function expectsChannelFirst(session: ort.InferenceSession, inputName: string): boolean {
  const metadata = session.inputMetadata.find((entry) => entry.name === inputName);
  if (!metadata || !metadata.isTensor) return false;
  const shape = metadata.shape;
  const middle = shape[1];
  const last = shape[2];
  return (
    shape.length === 3 && middle === CAMPP_EMBEDDING_DIMENSION && last !== CAMPP_EMBEDDING_DIMENSION
  );
}

function feedFor(
  session: ort.InferenceSession,
  inputName: string,
  pcm16: Int16Array,
): { tensor: ort.Tensor; frames: number } | null {
  const fbank = extractKaldiFbank80(pcm16, CAMPP_SAMPLE_RATE);
  if (fbank.frames === 0) return null;
  const { frames, bins, data: fbankData } = fbank;
  if (expectsChannelFirst(session, inputName)) {
    const transposed = new Float32Array(bins * frames);
    for (let frame = 0; frame < frames; frame += 1) {
      for (let bin = 0; bin < bins; bin += 1) {
        transposed[bin * frames + frame] = fbankData[frame * bins + bin]!;
      }
    }
    return {
      tensor: new ort.Tensor("float32", transposed, [1, bins, frames]),
      frames,
    };
  }
  return {
    tensor: new ort.Tensor("float32", fbankData, [1, frames, bins]),
    frames,
  };
}

async function embed(
  session: ort.InferenceSession,
  pcm16: Int16Array,
): Promise<Float32Array | null> {
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  if (!inputName || !outputName) {
    throw new Error("cam++ model has no input or output");
  }
  const feed = feedFor(session, inputName, pcm16);
  if (!feed) return null;
  const outputs = await session.run({ [inputName]: feed.tensor });
  const output = outputs[outputName] ?? outputs[Object.keys(outputs)[0]!];
  if (!output) throw new Error("cam++ model returned no output");
  const raw = output.data;
  if (!(raw instanceof Float32Array) || raw.length === 0) return null;
  let sumSquares = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const value = raw[i]!;
    if (!Number.isFinite(value)) return null;
    sumSquares += value * value;
  }
  if (sumSquares === 0 || !Number.isFinite(sumSquares)) return null;
  return l2Normalize(raw);
}

async function handle(request: EmbeddingWorkerRequest): Promise<void> {
  const { id, pcm16, sampleRate } = request;
  try {
    if (sampleRate !== CAMPP_SAMPLE_RATE) {
      throw new Error(`embedding-worker requires 16 kHz audio, got ${sampleRate} Hz`);
    }
    const session = await loadSession();
    const embedding = await embed(session, pcm16);
    if (embedding) {
      port.postMessage({ id, ok: true, embedding } satisfies EmbeddingWorkerResponse, [
        embedding.buffer as ArrayBuffer,
      ]);
    } else {
      port.postMessage({ id, ok: true, embedding: null } satisfies EmbeddingWorkerResponse);
    }
  } catch (error) {
    port.postMessage({
      id,
      ok: false,
      error: errorMessage(error),
    } satisfies EmbeddingWorkerResponse);
  }
}

// Serialize requests: onnxruntime-web runs one inference at a time, and a
// cancelled request may still be unwinding in the WASM backend.
let chain: Promise<void> = Promise.resolve();
port.on("message", (request: EmbeddingWorkerRequest) => {
  chain = chain.then(
    () => handle(request),
    () => handle(request),
  );
});

loadSession().then(
  () => {
    port.postMessage({ kind: "ready" } satisfies EmbeddingWorkerResponse);
  },
  (error: unknown) => {
    port.postMessage({
      kind: "fatal",
      error: errorMessage(error),
    } satisfies EmbeddingWorkerResponse);
  },
);
