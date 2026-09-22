/**
 * The STT benchmark harness (spec "Benchmark harness", §10).
 *
 * Four questions, four modes, one code path each — every mode drives the same
 * locator, process module, port and service the app itself uses, so a number
 * measured here is a number about the shipped pipeline and not about a
 * benchmark-only replica:
 *
 * - `throughput` — how fast does this model transcribe? One whole file, one
 *   request, wall time and real-time ratio.
 * - `realtime` — does the app keep up? Two fixtures fed through
 *   `chunkIntoFrames` + one `createVadChannel` each, paced at 1× wall clock,
 *   into the real `TranscriptionService` with a fake event log. Reports
 *   per-segment close-to-event latency, peak queue depth and `droppedCount`.
 * - `accuracy` — word error rate against a reference transcript. The
 *   meaning-changing-error count (names, numbers, negations, conditions,
 *   technical terms) is counted by hand from the printed hypothesis; this
 *   script deliberately does not guess at it.
 * - `sweep` — §10's matrix: `realtime` re-run over silence-to-close
 *   (350/560/750 ms) × max segment length (4/6/12 s).
 *
 * Fixtures live in `apps/desktop/bench-fixtures/` and are gitignored: audio is
 * never committed. Any fixture synthesised with macOS `say` produces numbers
 * about synthesised speech, not about human recordings — label them that way.
 */

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { floatTo16BitPcm } from "@invisible-assistant/overlay-core/audio-math";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { decodeWav } from "@invisible-assistant/overlay-core/testing";
import {
  chunkIntoFrames,
  createVadChannel,
  DEFAULT_VAD_CONFIG,
  type VadConfig,
  type VadSegment,
} from "@invisible-assistant/overlay-core/vad";
import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";
import { wordErrorRate } from "@invisible-assistant/overlay-core/wer";
import { resolveWhisperRuntime } from "../src/main/transcription/runtime-locator";
import { startWhisperServer } from "../src/main/transcription/whisper-process";
import { TranscriptionService } from "../src/main/transcription/transcription-service";
import { createWhisperServerTranscription } from "../src/main/transcription/whisper-server-transcription";

const SAMPLE_RATE = 16000;
const SWEEP_SILENCE_MS = [350, 560, 750];
const SWEEP_MAX_SECONDS = [4, 6, 12];
/** Generous enough that a slow model finishes rather than reporting a false stall. */
const SETTLE_DEADLINE_MS = 300_000;

export type BenchMode = "throughput" | "realtime" | "accuracy" | "sweep";

export interface BenchOptions {
  mode: BenchMode;
  userData: string;
  modelId: string;
  wav: string | null;
  mic: string | null;
  system: string | null;
  reference: string | null;
  silenceMs: number;
  maxSeconds: number;
}

export function parseBenchArgs(argv: string[]): BenchOptions {
  const [mode, ...rest] = argv;
  if (mode !== "throughput" && mode !== "realtime" && mode !== "accuracy" && mode !== "sweep") {
    throw new Error(`unknown mode "${mode}"; expected throughput | realtime | accuracy | sweep`);
  }
  const get = (flag: string): string | null => {
    const i = rest.indexOf(flag);
    return i >= 0 ? (rest[i + 1] ?? null) : null;
  };
  const userData = get("--user-data");
  if (!userData) throw new Error("--user-data is required");
  return {
    mode,
    userData,
    modelId: get("--model") ?? "large-v3-turbo",
    wav: get("--wav"),
    mic: get("--mic"),
    system: get("--system"),
    reference: get("--reference"),
    silenceMs: Number(
      get("--silence-ms") ??
        DEFAULT_VAD_CONFIG.silenceFramesToEndSegment * DEFAULT_VAD_CONFIG.frameDurationMs,
    ),
    maxSeconds: Number(get("--max-seconds") ?? DEFAULT_VAD_CONFIG.maxSegmentSeconds),
  };
}

export function summarize(values: number[]): { median: number; p95: number; max: number } {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
  return { median: at(0.5), p95: at(0.95), max: sorted.at(-1) ?? 0 };
}

/**
 * Hands every frame to `sink` in order, waiting one frame duration between
 * them. The wait is injected so the cadence is testable without a real clock,
 * and so the live caller can pass a drift-correcting sleep
 * ({@link createPacedSleep}) without changing what this function promises.
 */
export async function paceFrames(
  frames: Float32Array[],
  frameDurationMs: number,
  sink: (frame: Float32Array, index: number) => void,
  sleep: (ms: number) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < frames.length; i += 1) {
    sink(frames[i]!, i);
    await sleep(frameDurationMs);
  }
}

/**
 * A `sleep` for {@link paceFrames} that paces against a moving deadline rather
 * than against its own return. A plain `setTimeout(20)` per frame overshoots
 * by a millisecond or two every time, and over the thousands of frames in a
 * minute of audio that compounds into feeding the pipeline noticeably *slower*
 * than real time — which would quietly understate queue pressure, the exact
 * thing `realtime` exists to measure.
 */
export function createPacedSleep(
  now: () => number = Date.now,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): (ms: number) => Promise<void> {
  let target = now();
  return async (ms: number) => {
    target += ms;
    await wait(Math.max(0, target - now()));
  };
}

function vadConfig(options: BenchOptions): VadConfig {
  return {
    ...DEFAULT_VAD_CONFIG,
    silenceFramesToEndSegment: Math.round(options.silenceMs / DEFAULT_VAD_CONFIG.frameDurationMs),
    maxSegmentSeconds: options.maxSeconds,
  };
}

function required(value: string | null, flag: string, mode: BenchMode): string {
  if (!value) throw new Error(`${flag} is required for mode "${mode}"`);
  return value;
}

async function rssMb(pid: number): Promise<number | null> {
  try {
    const { stdout } = await promisify(execFile)("ps", ["-o", "rss=", "-p", String(pid)]);
    return Math.round(Number(stdout.trim()) / 1024);
  } catch {
    return null; // the child is already gone; a fabricated 0 would read as a real measurement
  }
}

async function withServer<T>(
  options: BenchOptions,
  body: (baseUrl: string, pid: number) => Promise<T>,
): Promise<T> {
  const resolution = await resolveWhisperRuntime(options.userData, options.modelId);
  if (!resolution.ok) throw new Error(resolution.instructions);
  const t0 = performance.now();
  const handle = await startWhisperServer({
    binaryPath: resolution.binaryPath,
    modelPath: resolution.modelPath,
    // The same speech gate the app runs with (ADR-0016), so the bench measures the real pipeline.
    vadModelPath: resolution.vadModelPath,
    userData: options.userData,
    engineRunId: `bench-${Date.now()}`,
  });
  console.log(
    `cold start: ${Math.round(performance.now() - t0)} ms; rss after load: ${await rssMb(handle.pid)} MB`,
  );
  try {
    return await body(handle.baseUrl, handle.pid);
  } finally {
    await handle.stop();
  }
}

interface Fixture {
  sampleRate: number;
  samples: Float32Array;
}

async function loadWav(path: string): Promise<Fixture> {
  const wav = decodeWav(new Uint8Array(await readFile(path)));
  if (wav.sampleRate !== SAMPLE_RATE) {
    throw new Error(`${path} must be 16 kHz mono, got ${wav.sampleRate} Hz`);
  }
  return wav;
}

function audioMsOf(fixture: Fixture): number {
  return Math.round((fixture.samples.length / SAMPLE_RATE) * 1000);
}

async function runThroughput(options: BenchOptions): Promise<void> {
  const wav = await loadWav(required(options.wav, "--wav", options.mode));
  await withServer(options, async (baseUrl, pid) => {
    const port = createWhisperServerTranscription(baseUrl);
    const t0 = performance.now();
    const result = await port.transcribe(encodeWav16(floatTo16BitPcm(wav.samples), SAMPLE_RATE));
    const ms = performance.now() - t0;
    const audioMs = audioMsOf(wav);
    console.log(
      JSON.stringify({
        mode: "throughput",
        model: options.modelId,
        wav: options.wav,
        audioMs,
        wallMs: Math.round(ms),
        realTimeRatio: +(audioMs / ms).toFixed(1),
        rssMb: await rssMb(pid),
        text: result.text,
      }),
    );
  });
}

/**
 * `start()` is synchronous by design (spec §7) — locate/spawn/readiness
 * continue in the background. Every dependency is faked here, so `ready`
 * arrives within a few microtasks; polling for it rather than sleeping a fixed
 * interval keeps the benchmark from feeding audio at a status that would
 * refuse it.
 */
async function waitForReady(service: TranscriptionService, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = service.getState();
    if (state.status === "ready") return;
    if (state.status === "error") throw new Error(`engine failed to start: ${state.detail}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`engine was not ready after ${timeoutMs} ms`);
}

async function runRealtime(options: BenchOptions): Promise<void> {
  const config = vadConfig(options);
  const frameSamples = Math.round((SAMPLE_RATE * config.frameDurationMs) / 1000);
  const inputs = {
    mic: options.mic ? await loadWav(options.mic) : null,
    system: options.system ? await loadWav(options.system) : null,
  };
  if (!inputs.mic && !inputs.system) {
    throw new Error(`--mic and/or --system is required for mode "${options.mode}"`);
  }
  await withServer(options, async (baseUrl, pid) => {
    const appended: SessionEvent[] = [];
    const latencies: number[] = [];
    /** Segment key → wall clock at which the VAD closed it. */
    const pendingClose = new Map<string, number>();
    const refusals: string[] = [];
    let peakQueue = 0;
    let dropped = 0;
    const service = new TranscriptionService({
      userData: options.userData,
      getModelId: () => options.modelId,
      getCurrentSessionId: () => "bench",
      appendAndBroadcast: async (event) => {
        appended.push(event);
        // `speechFromTranscription` carries the segment's `startedAt` through
        // as `event.t`, and maps mic→me / system→them, so this key is exactly
        // the one the submit side wrote.
        const key = `${event.kind === "speech" ? event.speaker : "x"}:${event.t}`;
        const closedAt = pendingClose.get(key);
        if (closedAt !== undefined) {
          latencies.push(Date.now() - closedAt);
          pendingClose.delete(key);
        }
      },
      onStateChanged: (state) => {
        peakQueue = Math.max(peakQueue, state.queueDepth);
        dropped = state.droppedCount;
      },
      locate: async () => ({
        ok: true,
        binaryPath: "",
        modelPath: "",
        modelId: options.modelId,
        vadModelPath: null,
      }),
      // The real server is already up (withServer owns it); this hands the
      // service that server without spawning a second one. `exited` must never
      // resolve — a resolved `exited` is how the service learns the child died.
      startProcess: async () => ({
        pid,
        port: 0,
        baseUrl,
        exited: new Promise<number | null>(() => {}),
        stop: async () => {},
      }),
      cleanupOrphans: async () => "none",
      createPort: () => createWhisperServerTranscription(baseUrl),
      maxSegmentSeconds: options.maxSeconds,
    });
    const { engineRunId } = service.start("bench");
    await waitForReady(service);

    const origin = Date.now();
    const sequences = { mic: 0, system: 0 };
    const submitClosed = (channel: "mic" | "system", closed: VadSegment): void => {
      const speaker = channel === "mic" ? "me" : "them";
      const startSample = closed.startFrameIndex * frameSamples;
      const endSample = (closed.endFrameIndex + 1) * frameSamples;
      const samples = new Float32Array(closed.frames.length * frameSamples);
      closed.frames.forEach((f, i) => samples.set(f, i * frameSamples));
      // 16 000 samples/s ÷ 1000 = 16 samples/ms, and a frame is a whole number
      // of milliseconds, so both of these are exact integers — the same
      // `startedAt` the appended event will carry as `event.t`, which is what
      // makes the latency key below match on the way back.
      const startedAt = origin + startSample / 16;
      const closedAt = origin + endSample / 16;
      pendingClose.set(`${speaker}:${startedAt}`, Date.now());
      const result = service.submit({
        sessionId: "bench",
        engineRunId,
        channel,
        sequence: sequences[channel]++,
        startSample,
        endSample,
        startedAt,
        closedAt,
        emittedAt: Date.now(),
        endReason: closed.endReason,
        sampleRate: SAMPLE_RATE,
        pcm16: floatTo16BitPcm(samples),
      });
      if (!result.accepted) refusals.push(result.reason ?? "unknown");
    };
    const feed = async (channel: "mic" | "system", wav: Fixture): Promise<void> => {
      const vad = createVadChannel(channel, config);
      await paceFrames(
        chunkIntoFrames(wav.samples, SAMPLE_RATE, config.frameDurationMs),
        config.frameDurationMs,
        (frame) => {
          const closed = vad.pushFrame(frame);
          if (closed) submitClosed(channel, closed);
        },
        createPacedSleep(),
      );
      // A fixture ends mid-phrase: the last block of speech has no trailing
      // silence to close it, so without this the tail of every file would
      // never be transcribed and `segments` would quietly undercount. This is
      // the same flush the app performs at an Ask cutoff (spec §7).
      const tail = vad.flush(vad.lastFrameIndex());
      if (tail) submitClosed(channel, tail);
    };
    const feedStart = Date.now();
    await Promise.all([
      inputs.mic ? feed("mic", inputs.mic) : Promise.resolve(),
      inputs.system ? feed("system", inputs.system) : Promise.resolve(),
    ]);
    const feedWallMs = Date.now() - feedStart;
    const settle = await service.waitForSettled(
      { mic: sequences.mic - 1, system: sequences.system - 1 },
      SETTLE_DEADLINE_MS,
    );
    console.log(
      JSON.stringify({
        mode: "realtime",
        model: options.modelId,
        // `silenceMs` is what was *asked for*; the VAD counts whole 20 ms
        // frames, so 350 ms becomes 18 frames (360 ms) and 750 ms becomes 38
        // (760 ms). Both are recorded so a published table cannot attribute a
        // result to a threshold that was never in effect.
        silenceMs: options.silenceMs,
        silenceFramesToEndSegment: config.silenceFramesToEndSegment,
        effectiveSilenceMs: config.silenceFramesToEndSegment * config.frameDurationMs,
        maxSeconds: options.maxSeconds,
        audioMs: Math.max(
          inputs.mic ? audioMsOf(inputs.mic) : 0,
          inputs.system ? audioMsOf(inputs.system) : 0,
        ),
        feedWallMs,
        submitted: sequences.mic + sequences.system,
        segments: appended.length,
        latencySamples: latencies.length,
        latencyMs: summarize(latencies),
        peakQueue,
        dropped,
        refusals,
        settled: settle.settled,
        pending: settle.pending,
        rssMb: await rssMb(pid),
      }),
    );
    console.log("--- transcript ---");
    console.log(
      appended.map((e) => (e.kind === "speech" ? `${e.speaker}: ${e.text}` : "")).join("\n"),
    );
    await service.stop();
  });
}

async function runAccuracy(options: BenchOptions): Promise<void> {
  const wav = await loadWav(required(options.wav, "--wav", options.mode));
  const reference = await readFile(
    required(options.reference, "--reference", options.mode),
    "utf8",
  );
  await withServer(options, async (baseUrl) => {
    const result = await createWhisperServerTranscription(baseUrl).transcribe(
      encodeWav16(floatTo16BitPcm(wav.samples), SAMPLE_RATE),
    );
    console.log(
      JSON.stringify({
        mode: "accuracy",
        model: options.modelId,
        wav: options.wav,
        reference: options.reference,
        ...wordErrorRate(reference, result.text),
      }),
    );
    console.log(`--- hypothesis ---\n${result.text}`);
    console.log(
      "--- count meaning-changing errors by hand: names, numbers, negations, conditions, technical terms ---",
    );
  });
}

async function runSweep(options: BenchOptions): Promise<void> {
  for (const silenceMs of SWEEP_SILENCE_MS) {
    for (const maxSeconds of SWEEP_MAX_SECONDS) {
      console.log(`=== sweep cell: silence ${silenceMs} ms × max ${maxSeconds} s ===`);
      await runRealtime({ ...options, silenceMs, maxSeconds });
    }
  }
}

if (import.meta.main) {
  const options = parseBenchArgs(process.argv.slice(2));
  const run = {
    throughput: runThroughput,
    realtime: runRealtime,
    accuracy: runAccuracy,
    sweep: runSweep,
  }[options.mode];
  run(options).catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
