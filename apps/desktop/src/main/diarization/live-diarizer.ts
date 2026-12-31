/**
 * Stage A live speaker clustering (ADR-0096).
 *
 * Owns one onnxruntime-web WASM worker (or an injected `createPort` in tests)
 * and one in-memory `OnlineSpeakerClusterer` per capture channel. Finals get
 * priority over preview embeddings; audio is cropped to the last four seconds
 * before Fbank extraction so a long segment never stalls the single-threaded
 * WASM worker. Centroids and embeddings live in this object for one session
 * only and are never written to disk.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { sessionDir, isValidSessionId } from "@invisible-assistant/overlay-core/session-store";
import type { Speaker, VoiceId } from "@invisible-assistant/overlay-core/session-context";
import { OnlineSpeakerClusterer } from "@invisible-assistant/overlay-core/speaker-clusterer";
import type { SpeakerEmbeddingPort } from "@invisible-assistant/overlay-core/speaker-embedding-port";
import { voiceChannel, voiceNumber } from "@invisible-assistant/overlay-core/speakers";
import { isVoiceId } from "@invisible-assistant/overlay-core/session-context";
import { log } from "../observability/log";
import type {
  EmbeddingWorkerData,
  EmbeddingWorkerRequest,
  EmbeddingWorkerResponse,
} from "./embedding-worker";

/** Highest voice number already used in a stored session, plus one per channel. */
export interface VoiceNextIndex {
  me?: number;
  them?: number;
}

/** The narrow surface `TranscriptionService` needs from live clustering. */
export interface LiveDiarizerPort {
  /** The session whose clusterers are live, or `null` before the first start. */
  currentSessionId(): string | null;
  onSessionStarted(sessionId: string, existingNextIndex?: VoiceNextIndex): void;
  extractForFinal(
    pcm16: Uint8Array,
    sampleRate: number,
    durationMs: number,
    signal?: AbortSignal,
  ): Promise<Float32Array | null>;
  assign(channel: Speaker, embedding: Float32Array, durationMs: number): VoiceId | undefined;
  hasWaitingFinal(): boolean;
  /**
   * Read-only speaker attribution for a live caption (ADR-0096). Returns null
   * when disabled, too short, a final is waiting, the worker is busy, or the
   * channel has no cluster yet; never spawns or mutates clusters.
   */
  previewVoiceId(
    channel: "mic" | "system",
    pcm16: Uint8Array,
    sampleRate: number,
    durationMs: number,
    signal?: AbortSignal,
  ): Promise<VoiceId | null>;
}

export interface LiveDiarizerOptions {
  /** Live gate: the setting and the downloaded model bundle, read per extraction. */
  enabled?: () => boolean;
  /** The installed CAM++ ONNX file, or a getter that resolves it. */
  modelPath: string | (() => string | null);
  /** Test seam; defaults to a Node `worker_threads` port. */
  createPort?: (modelPath: string) => SpeakerEmbeddingPort;
  /** Center/last-four-second crop limit for finals: 4 s at 16 kHz PCM16LE. */
  maxFinalAudioBytes?: number;
  /** How long a final queued behind another worker request waits before yielding. */
  finalWaitBudgetMs?: number;
}

export interface ManagedEmbeddingPort extends SpeakerEmbeddingPort {
  dispose?(): void;
}

const DEFAULT_MAX_FINAL_AUDIO_BYTES = 128_000;
/** Live-caption previews crop to the last 3 s at 16 kHz PCM16LE (~30-50 ms WASM). */
const PREVIEW_CROP_AUDIO_BYTES = 96_000;
/** Shortest caption `previewAssign` may attribute (matches the clusterer config). */
const PREVIEW_MIN_DURATION_MS = 1_200;
const DEFAULT_FINAL_WAIT_BUDGET_MS = 250;
const DEFAULT_WORKER_REQUEST_TIMEOUT_MS = 5_000;
const SAMPLE_RATE = 16_000;
const SPEAKERS_FILENAME = "speakers.json";
const EVENTS_FILENAME = "events.jsonl";

function abortError(): Error {
  const error = new Error("embedding extraction aborted");
  error.name = "AbortError";
  return error;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** A worker-backed `SpeakerEmbeddingPort`; one request at a time, serialized in the worker. */
export class WorkerEmbeddingPort implements ManagedEmbeddingPort {
  private readonly worker: Worker;
  private readonly pending = new Map<
    number,
    {
      resolve: (embedding: Float32Array | null) => void;
      reject: (error: Error) => void;
      cleanup: () => void;
    }
  >();
  private readonly ready: Promise<void>;
  private readonly readySignal: {
    resolve: () => void;
    reject: (error: Error) => void;
    settled: boolean;
  };
  private nextId = 0;
  private disposed = false;
  private dead = false;

  constructor(workerPath: string, modelPath: string) {
    this.worker = new Worker(workerPath, {
      workerData: { modelPath } satisfies EmbeddingWorkerData,
    });
    // The worker must not keep a quitting app alive; `dispose()` still stops it.
    this.worker.unref();
    let resolveReady!: () => void;
    let rejectReady!: (error: Error) => void;
    this.ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    this.readySignal = { resolve: resolveReady, reject: rejectReady, settled: false };
    // A startup failure with no extraction yet must not become an unhandled rejection.
    void this.ready.catch(() => {});
    this.worker.on("message", (message: EmbeddingWorkerResponse) => this.onMessage(message));
    this.worker.on("error", (error) => {
      this.dead = true;
      this.failAll(error);
    });
    this.worker.on("exit", (code) => {
      this.dead = true;
      if (!this.disposed) this.failAll(new Error(`embedding worker exited with code ${code}`));
    });
  }

  extract(
    pcm16: Int16Array,
    sampleRate: number,
    signal?: AbortSignal,
  ): Promise<Float32Array | null> {
    if (this.disposed) return Promise.reject(new Error("embedding worker disposed"));
    if (this.dead) return Promise.reject(new Error("embedding worker is dead"));
    if (signal?.aborted) return Promise.reject(abortError());
    return this.ready.then(
      () =>
        new Promise<Float32Array | null>((resolve, reject) => {
          if (this.disposed) {
            reject(new Error("embedding worker disposed"));
            return;
          }
          if (this.dead) {
            reject(new Error("embedding worker is dead"));
            return;
          }
          if (signal?.aborted) {
            reject(abortError());
            return;
          }
          const id = this.nextId;
          this.nextId += 1;
          let timeout: ReturnType<typeof setTimeout> | undefined;
          const onAbort = (): void => {
            const entry = this.pending.get(id);
            if (!entry) return;
            this.pending.delete(id);
            if (timeout !== undefined) clearTimeout(timeout);
            entry.cleanup();
            entry.reject(abortError());
          };
          const cleanup = (): void => {
            if (timeout !== undefined) clearTimeout(timeout);
            signal?.removeEventListener("abort", onAbort);
          };
          signal?.addEventListener("abort", onAbort, { once: true });
          timeout = setTimeout(() => {
            const entry = this.pending.get(id);
            if (!entry) return;
            this.pending.delete(id);
            entry.cleanup();
            entry.reject(new Error("embedding worker request timed out"));
          }, DEFAULT_WORKER_REQUEST_TIMEOUT_MS);
          this.pending.set(id, { resolve, reject, cleanup });
          // The caller handed us an exclusive cropped copy, so transferring its
          // buffer is safe and avoids copying the PCM across threads.
          this.worker.postMessage({ id, pcm16, sampleRate } satisfies EmbeddingWorkerRequest, [
            pcm16.buffer as ArrayBuffer,
          ]);
        }),
    );
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.failAll(new Error("embedding worker disposed"));
    void this.worker.terminate();
  }

  private onMessage(message: EmbeddingWorkerResponse): void {
    if ("kind" in message) {
      if (!this.readySignal.settled) {
        this.readySignal.settled = true;
        if (message.kind === "ready") this.readySignal.resolve();
        else {
          const error = new Error(message.error);
          this.readySignal.reject(error);
          this.failAll(error);
        }
      }
      return;
    }
    const entry = this.pending.get(message.id);
    if (!entry) return;
    this.pending.delete(message.id);
    entry.cleanup();
    if (message.ok) entry.resolve(message.embedding);
    else entry.reject(new Error(message.error));
  }

  private failAll(error: Error): void {
    if (!this.readySignal.settled) {
      this.readySignal.settled = true;
      this.readySignal.reject(error);
    }
    for (const [id, entry] of this.pending) {
      this.pending.delete(id);
      entry.cleanup();
      entry.reject(error);
    }
  }
}

interface InFlightJob {
  priority: Priority;
}

interface FinalWaiter {
  pcm16: Uint8Array;
  sampleRate: number;
  durationMs: number;
  signal?: AbortSignal;
  resolve: (embedding: Float32Array | null) => void;
  timer: ReturnType<typeof setTimeout> | null;
  onAbort: (() => void) | null;
  done: boolean;
}

type Priority = "final" | "preview";

export class LiveDiarizer implements LiveDiarizerPort {
  private readonly options: LiveDiarizerOptions;
  private readonly maxFinalAudioBytes: number;
  private readonly finalWaitBudgetMs: number;
  private readonly createPort: (modelPath: string) => SpeakerEmbeddingPort;
  private clusterers: Record<Speaker, OnlineSpeakerClusterer>;
  private sessionId: string | null = null;
  private port: SpeakerEmbeddingPort | null = null;
  private inFlight: InFlightJob | null = null;
  private finalWaiter: FinalWaiter | null = null;
  /** Active `extractForFinal` calls, queued or running: previews yield while this is non-zero. */
  private pendingFinals = 0;
  private crashRestarts = 0;
  private disabledForSession = false;
  private disposed = false;

  constructor(options: LiveDiarizerOptions) {
    this.options = options;
    this.maxFinalAudioBytes = options.maxFinalAudioBytes ?? DEFAULT_MAX_FINAL_AUDIO_BYTES;
    this.finalWaitBudgetMs = options.finalWaitBudgetMs ?? DEFAULT_FINAL_WAIT_BUDGET_MS;
    this.createPort =
      options.createPort ??
      ((modelPath) => new WorkerEmbeddingPort(join(__dirname, "embedding-worker.js"), modelPath));
    this.clusterers = this.freshClusterers();
  }

  currentSessionId(): string | null {
    return this.sessionId;
  }

  /**
   * Starts a new session (or resumes the same one). The same session keeps
   * its in-memory clusterers; a new one starts from `existingNextIndex` so a
   * continued call never reuses a saved `VoiceId`.
   */
  onSessionStarted(sessionId: string, existingNextIndex?: VoiceNextIndex): void {
    if (this.sessionId === sessionId) return;
    this.sessionId = sessionId;
    this.crashRestarts = 0;
    this.disabledForSession = false;
    this.clusterers = this.freshClusterers(existingNextIndex);
  }

  /** True while any final is queued or running: previews must stay out of the worker. */
  hasWaitingFinal(): boolean {
    return this.pendingFinals > 0;
  }

  assign(channel: Speaker, embedding: Float32Array, durationMs: number): VoiceId | undefined {
    return this.clusterers[channel].assign(embedding, durationMs);
  }

  /** Read-only preview assignment for live captions (step-11). */
  previewAssign(channel: Speaker, embedding: Float32Array, durationMs: number): VoiceId | null {
    return this.clusterers[channel].previewAssign(embedding, durationMs);
  }

  extractForFinal(
    pcm16: Uint8Array,
    sampleRate: number,
    durationMs: number,
    signal?: AbortSignal,
  ): Promise<Float32Array | null> {
    this.pendingFinals += 1;
    return this.scheduleFinal(pcm16, sampleRate, durationMs, signal).finally(() => {
      this.pendingFinals -= 1;
    });
  }

  extractForPreview(
    pcm16: Uint8Array,
    sampleRate: number,
    durationMs: number,
    signal?: AbortSignal,
    maxAudioBytes = this.maxFinalAudioBytes,
  ): Promise<Float32Array | null> {
    if (this.pendingFinals > 0 || this.inFlight !== null || !this.canExtract() || signal?.aborted) {
      return Promise.resolve(null);
    }
    return this.startJob("preview", pcm16, sampleRate, durationMs, signal, maxAudioBytes);
  }

  /**
   * Read-only live-caption speaker attribution (ADR-0096). Refuses immediately
   * while a final owns the worker or the channel has no cluster yet, crops the
   * audio to the last 3 s, and never mutates the clusterer.
   */
  previewVoiceId(
    channel: "mic" | "system",
    pcm16: Uint8Array,
    sampleRate: number,
    durationMs: number,
    signal?: AbortSignal,
  ): Promise<VoiceId | null> {
    if (!this.canExtract() || signal?.aborted) return Promise.resolve(null);
    if (!Number.isFinite(durationMs) || durationMs < PREVIEW_MIN_DURATION_MS) {
      return Promise.resolve(null);
    }
    if (this.hasWaitingFinal() || this.inFlight !== null) return Promise.resolve(null);
    const speaker: Speaker = channel === "mic" ? "me" : "them";
    if (this.clusterers[speaker].clusterCount() === 0) return Promise.resolve(null);
    if (sampleRate !== SAMPLE_RATE) return Promise.resolve(null);
    const sessionAtStart = this.sessionId;
    return this.extractForPreview(
      pcm16,
      sampleRate,
      durationMs,
      signal,
      PREVIEW_CROP_AUDIO_BYTES,
    ).then((embedding) => {
      if (!embedding || this.sessionId !== sessionAtStart) return null;
      return this.previewAssign(speaker, embedding, durationMs);
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.finalWaiter) this.settleWaiter(this.finalWaiter, null);
    this.disposePort();
  }

  private freshClusterers(
    existingNextIndex?: VoiceNextIndex,
  ): Record<Speaker, OnlineSpeakerClusterer> {
    return {
      me: new OnlineSpeakerClusterer("me", { initialNextIndex: existingNextIndex?.me }),
      them: new OnlineSpeakerClusterer("them", { initialNextIndex: existingNextIndex?.them }),
    };
  }

  private modelPath(): string | null {
    const value =
      typeof this.options.modelPath === "function"
        ? this.options.modelPath()
        : this.options.modelPath;
    return value && value.length > 0 ? value : null;
  }

  private canExtract(): boolean {
    if (this.disposed || this.disabledForSession) return false;
    if (this.options.enabled && !this.options.enabled()) return false;
    return this.modelPath() !== null;
  }

  private scheduleFinal(
    pcm16: Uint8Array,
    sampleRate: number,
    durationMs: number,
    signal?: AbortSignal,
  ): Promise<Float32Array | null> {
    if (!this.canExtract() || signal?.aborted) return Promise.resolve(null);
    if (!this.inFlight) return this.startJob("final", pcm16, sampleRate, durationMs, signal);

    // A lower-priority request (or an unexpected concurrent final) owns the
    // worker: hold this final in the one-slot waiter until it is free or its
    // budget/signal expires. Only the latest final keeps the slot.
    if (this.finalWaiter) this.settleWaiter(this.finalWaiter, null);
    return new Promise<Float32Array | null>((resolve) => {
      const waiter: FinalWaiter = {
        pcm16,
        sampleRate,
        durationMs,
        signal,
        resolve,
        timer: null,
        onAbort: null,
        done: false,
      };
      waiter.timer = setTimeout(() => this.settleWaiter(waiter, null), this.finalWaitBudgetMs);
      if (signal) {
        waiter.onAbort = () => this.settleWaiter(waiter, null);
        signal.addEventListener("abort", waiter.onAbort, { once: true });
      }
      this.finalWaiter = waiter;
    });
  }

  private settleWaiter(waiter: FinalWaiter, value: Float32Array | null): void {
    if (waiter.done) return;
    waiter.done = true;
    if (waiter.timer) clearTimeout(waiter.timer);
    if (waiter.signal && waiter.onAbort) {
      waiter.signal.removeEventListener("abort", waiter.onAbort);
    }
    if (this.finalWaiter === waiter) this.finalWaiter = null;
    waiter.resolve(value);
  }

  private pumpWaiter(): void {
    const waiter = this.finalWaiter;
    if (!waiter || waiter.done || this.inFlight || this.disposed) return;
    // Detach the waiter from its timeout/listener before taking it as a job.
    if (waiter.timer) clearTimeout(waiter.timer);
    waiter.timer = null;
    if (waiter.signal && waiter.onAbort) {
      waiter.signal.removeEventListener("abort", waiter.onAbort);
    }
    waiter.onAbort = null;
    this.finalWaiter = null;
    waiter.done = true;
    if (waiter.signal?.aborted || !this.canExtract()) {
      waiter.resolve(null);
      return;
    }
    void this.startJob(
      "final",
      waiter.pcm16,
      waiter.sampleRate,
      waiter.durationMs,
      waiter.signal,
    ).then((embedding) => waiter.resolve(embedding));
  }

  private startJob(
    priority: Priority,
    pcm16: Uint8Array,
    sampleRate: number,
    durationMs: number,
    signal?: AbortSignal,
    maxAudioBytes = this.maxFinalAudioBytes,
  ): Promise<Float32Array | null> {
    if (!this.canExtract() || signal?.aborted) return Promise.resolve(null);
    if (sampleRate !== SAMPLE_RATE || !Number.isFinite(durationMs) || durationMs <= 0) {
      return Promise.resolve(null);
    }
    const bytes = this.cropAudio(pcm16, maxAudioBytes);
    if (bytes.byteLength < 2) return Promise.resolve(null);
    const job: InFlightJob = { priority };
    this.inFlight = job;
    return this.runJob(bytes, sampleRate, signal).finally(() => {
      if (this.inFlight === job) this.inFlight = null;
      if (!this.disposed) this.pumpWaiter();
    });
  }

  private async runJob(
    bytes: Uint8Array,
    sampleRate: number,
    signal?: AbortSignal,
  ): Promise<Float32Array | null> {
    try {
      const port = this.ensurePort();
      if (!port) return null;
      // `bytes` is an exclusive copy made by `cropAudio`; the Int16Array view
      // is transferred to the worker without touching `segment.pcm16`.
      const pcm16 = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
      const embedding = await port.extract(pcm16, sampleRate, signal);
      if (!embedding || embedding.length === 0) return null;
      return embedding;
    } catch (error) {
      if (this.disposed) return null;
      if (signal?.aborted || isAbortError(error)) return null;
      this.handlePortFailure(error);
      return null;
    }
  }

  /**
   * Always copies, and keeps at most the last four seconds: the returned
   * bytes never alias `pcm16`'s buffer, so Parakeet's WAV encoding can still
   * read the original segment while the worker holds the crop.
   */
  private cropAudio(pcm16: Uint8Array, maxBytes = this.maxFinalAudioBytes): Uint8Array {
    // Drop a trailing odd byte first so every slice boundary stays 16-bit aligned.
    const evenLength = pcm16.byteLength & ~1;
    const limit = maxBytes & ~1;
    const start = Math.max(0, evenLength - limit);
    const copy = new Uint8Array(evenLength - start);
    copy.set(pcm16.subarray(start, evenLength));
    return copy;
  }

  private ensurePort(): SpeakerEmbeddingPort | null {
    if (this.port) return this.port;
    const modelPath = this.modelPath();
    if (!modelPath) return null;
    try {
      this.port = this.createPort(modelPath);
      return this.port;
    } catch (error) {
      this.handlePortFailure(error);
      return null;
    }
  }

  private handlePortFailure(error: unknown): void {
    this.disposePort();
    const message = error instanceof Error ? error.message : String(error);
    if (this.crashRestarts < 1) {
      this.crashRestarts += 1;
      log("warn", "diarization.workerRestarting", { error: message });
      return;
    }
    // One restart per session: a second failure leaves Stage A off until the
    // next session starts rather than spawning a crash loop.
    this.disabledForSession = true;
    log("warn", "diarization.workerDisabled", { error: message });
  }

  private disposePort(): void {
    const port = this.port;
    this.port = null;
    if (!port) return;
    const dispose = (port as ManagedEmbeddingPort).dispose;
    if (typeof dispose === "function") {
      try {
        dispose.call(port);
      } catch {
        // Disposing a dead worker is best-effort.
      }
    }
  }
}

function recordVoice(max: { me: number; them: number }, value: unknown): void {
  if (!isVoiceId(value)) return;
  const channel = voiceChannel(value);
  const number = voiceNumber(value);
  if (!Number.isInteger(number) || number < 1) return;
  max[channel] = Math.max(max[channel], number);
}

/**
 * Scans a stored session's `events.jsonl` and `speakers.json` for its highest
 * `VoiceId` number per channel and returns `max + 1`, so a continued part's
 * new voice never collides with one already named in an earlier part.
 */
export function existingNextVoiceIndex(sessionsRoot: string, sessionId: string): VoiceNextIndex {
  const result: VoiceNextIndex = {};
  if (!isValidSessionId(sessionId)) return result;
  const dir = sessionDir(sessionsRoot, sessionId);
  const max = { me: 0, them: 0 };

  try {
    const text = readFileSync(join(dir, EVENTS_FILENAME), "utf8");
    for (const line of text.split("\n")) {
      if (line.trim().length === 0) continue;
      try {
        const event = JSON.parse(line) as { kind?: unknown; voiceId?: unknown };
        if (event.kind === "speech") recordVoice(max, event.voiceId);
      } catch {
        // A truncated tail line is ignored like the event log reader does.
      }
    }
  } catch {
    // No event log yet (fresh session).
  }

  try {
    const parsed = JSON.parse(readFileSync(join(dir, SPEAKERS_FILENAME), "utf8")) as unknown;
    if (parsed && typeof parsed === "object") {
      const sidecar = parsed as Record<string, unknown>;
      const labels = sidecar.labels;
      if (labels && typeof labels === "object") {
        for (const voiceId of Object.keys(labels)) recordVoice(max, voiceId);
      }
      for (const mapName of ["refined", "overrides"] as const) {
        const map = sidecar[mapName];
        if (!map || typeof map !== "object") continue;
        for (const voiceId of Object.values(map)) recordVoice(max, voiceId);
      }
      const merges = sidecar.merges;
      if (merges && typeof merges === "object") {
        for (const [from, into] of Object.entries(merges)) {
          recordVoice(max, from);
          recordVoice(max, into);
        }
      }
    }
  } catch {
    // No sidecar yet, or unreadable: events alone still bound the numbering.
  }

  if (max.me >= 1) result.me = max.me + 1;
  if (max.them >= 1) result.them = max.them + 1;
  return result;
}
