import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogRecord } from "@shared/types/log";
import { clearSinks, registerSink } from "../observability/log";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import type {
  TranscriptionPort,
  TranscriptionResponse,
} from "@invisible-assistant/overlay-core/transcription-port";
import type {
  CaptionPreview,
  CaptureChannel,
  LiveCaptionUpdate,
  SubmittedSegment,
  TranscriptionEngineState,
  VoiceId,
} from "@shared/types";
import {
  decodeDeadlineMs,
  TranscriptionService,
  type TranscriptionServiceDeps,
} from "./transcription-service";
import type { EngineProcessHandle } from "./engine-process";
import type { SpeakerEmbeddingPort } from "@invisible-assistant/overlay-core/speaker-embedding-port";
import { LiveDiarizer, type LiveDiarizerPort } from "../diarization/live-diarizer";

/** A port whose every call is a deferred the test resolves or rejects by hand, in order. */
function controlledPort() {
  const pending: Array<{
    resolve: (r: TranscriptionResponse) => void;
    reject: (e: Error) => void;
    signal?: AbortSignal;
  }> = [];
  const port: TranscriptionPort = {
    transcribe: (_wav, signal) =>
      new Promise((resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        pending.push({ resolve, reject, signal });
      }),
  };
  const text = (t: string): TranscriptionResponse => ({
    text: t,
    language: "en",
    segments: [{ text: t, meanTokenLogProb: undefined }],
  });
  return {
    port,
    calls: () => pending.length,
    resolveNext: (t: string) => pending.shift()!.resolve(text(t)),
    resolveNextWith: (r: TranscriptionResponse) => pending.shift()!.resolve(r),
    rejectNext: () => pending.shift()!.reject(new Error("http 500")),
  };
}

/**
 * `exited` stays pending until a test resolves it through `resolveExited`: a
 * real handle only exists once `/health` answered, so its child has not exited
 * yet. Pre-resolving it here would make the service's exit watcher fire on the
 * first microtask of every run.
 */
function fakeHandle(): EngineProcessHandle & {
  stopped: boolean;
  killed: boolean;
  resolveExited: (code: number | null) => void;
} {
  let resolveExited!: (code: number | null) => void;
  const exited = new Promise<number | null>((r) => {
    resolveExited = r;
  });
  const handle = {
    pid: 1,
    port: 1,
    baseUrl: "http://127.0.0.1:1",
    exited,
    resolveExited,
    stopped: false,
    killed: false,
    stop: async () => {
      handle.stopped = true;
    },
    kill: () => {
      handle.killed = true;
    },
  };
  return handle;
}

const segment = (over: Partial<SubmittedSegment> = {}): SubmittedSegment => {
  const samples = over.pcm16 ? over.pcm16.byteLength / 2 : 16000; // 1 s
  return {
    sessionId: "s1",
    engineRunId: "run",
    channel: "system",
    sequence: 0,
    startSample: 0,
    endSample: samples,
    startedAt: 10_000,
    closedAt: 10_000 + Math.round((samples / 16000) * 1000),
    emittedAt: 11_560,
    endReason: "silence",
    sampleRate: 16000,
    pcm16: over.pcm16 ?? new Uint8Array(samples * 2),
    ...over,
  };
};

let appended: SessionEvent[];
let states: TranscriptionEngineState[];
let currentSession: string | null;
let handle: ReturnType<typeof fakeHandle>;
/** The fake wall clock health reads, and the ticks the service scheduled. */
let clock: number;
let healthTicks: Array<() => void>;
const tickHealth = () => {
  for (const tick of healthTicks) tick();
};

/**
 * Every service a test builds, stopped after it. A service left running keeps
 * real timers (the gap coalescing window, a restart backoff) that would fire
 * during a later test and write into that test's `appended`: on a slow CI
 * runner the file outlives the 2 s gap window, and unrelated tests saw gaps.
 */
let built: TranscriptionService[] = [];

function service(over: Partial<TranscriptionServiceDeps> = {}, port?: TranscriptionPort) {
  handle = fakeHandle();
  const s = new TranscriptionService({
    userData: "/tmp/x",
    getModelId: () => "large-v3-turbo",
    getCurrentSessionId: () => currentSession,
    appendAndBroadcast: async (e) => {
      appended.push(e);
    },
    onStateChanged: (s) => {
      states.push(s);
    },
    locate: async () => ({
      ok: true,
      binaryPath: "/b",
      modelPath: "/m",
      modelId: "large-v3-turbo",
      vadModelPath: null,
    }),
    startProcess: async () => handle,
    cleanupOrphans: async () => "none",
    createPort: () => port ?? controlledPort().port,
    now: () => clock,
    // A failed decode does not wait for an exit unless a test asks it to.
    exitGraceMs: 0,
    scheduleHealthTick: (tick) => {
      healthTicks.push(tick);
      return () => {
        healthTicks = healthTicks.filter((t) => t !== tick);
      };
    },
    ...over,
  });
  built.push(s);
  return s;
}
const flush = () => new Promise((r) => setTimeout(r, 0));
/**
 * What a running capture owner reports: both channels delivering. Health is
 * `live` only with it (ADR-0035 point 3) — the engine alone is `starting`.
 */
const reportLiveCapture = (s: TranscriptionService, engineRunId: string) =>
  s.reportCaptureState({
    sessionId: "s1",
    engineRunId,
    speakingChannels: [],
    captureErrors: { mic: null, system: null },
    running: true,
    channels: { mic: "live", system: "live" },
  });

beforeEach(() => {
  appended = [];
  states = [];
  currentSession = "s1";
  clock = 1_000_000;
  healthTicks = [];
});
afterEach(async () => {
  const running = built;
  built = [];
  for (const s of running) await s.stop();
  vi.useRealTimers();
});

describe("TranscriptionService lifecycle", () => {
  it("start() assigns a run id synchronously, reports preparing then ready", async () => {
    const s = service();
    const { engineRunId } = s.start("s1");
    expect(s.getState()).toMatchObject({ status: "preparing", engineRunId });
    await flush();
    await flush();
    expect(s.getState().status).toBe("ready");
    expect(states.map((x) => x.status)).toEqual(["preparing", "ready"]);
  });

  it("reports error with the setup instructions when the runtime is missing, and keeps the session usable", async () => {
    const s = service({
      locate: async () => ({
        ok: false,
        missing: [{ what: "binary", expectedPath: "/b" }],
        instructions: "run setup",
      }),
    });
    s.start("s1");
    await flush();
    await flush();
    expect(s.getState()).toMatchObject({
      status: "error",
      detail: expect.stringContaining("run setup"),
    });
    expect(s.submit(segment({ engineRunId: s.currentRunId()! }))).toMatchObject({
      accepted: false,
    });
  });

  it("stop() invalidates the run, aborts the in-flight request, discards the queue and reaps the child", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    expect(s.submit(segment({ engineRunId: run, sequence: 0 })).accepted).toBe(true);
    expect(s.submit(segment({ engineRunId: run, sequence: 1 })).accepted).toBe(true);
    await flush();
    expect(c.calls()).toBe(1);
    await s.stop();
    expect(s.getState()).toMatchObject({
      status: "stopped",
      engineRunId: null,
      queueDepth: 0,
      inFlight: false,
    });
    expect(handle.stopped).toBe(true);
    expect(s.submit(segment({ engineRunId: run, sequence: 2 })).accepted).toBe(false);
    expect(appended).toEqual([]);
  });

  it("goes to error when the child exits after readiness and no restart is left, and stops accepting", async () => {
    const s = service({ maxRestarts: 0 });
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    expect(s.getState().status).toBe("ready");
    handle.resolveExited(1);
    await flush();
    expect(s.getState()).toMatchObject({ status: "error", engineRunId: run });
    expect(s.getState().detail).toContain("exit code 1");
    expect(s.submit(segment({ engineRunId: run })).accepted).toBe(false);
  });

  /**
   * The quit path's whole point. `prepare()` only assigns `run.handle` once
   * `startWhisperServer` has resolved — which, cold, is the seconds
   * `whisper-server` spends loading the model before `/health` answers. A
   * quit inside that window finds no handle to reap: without waiting for the
   * preparation itself, `stop({ awaitChild: true })` returns instantly, the
   * app exits, and the child is left loading with nobody to kill it.
   */
  it("stop({ awaitChild: true }) waits for a child that is still starting up", async () => {
    let release!: (h: EngineProcessHandle) => void;
    const s = service({
      startProcess: () =>
        new Promise<EngineProcessHandle>((resolve) => {
          release = resolve;
        }),
    });
    s.start("s1");
    await flush();
    expect(s.getState().status).toBe("preparing");

    let settled = false;
    const stopping = s.stop({ awaitChild: true }).then(() => {
      settled = true;
    });
    await flush();
    expect(settled).toBe(false); // the child is still loading its model
    expect(handle.stopped).toBe(false);

    release(handle);
    await stopping;
    expect(handle.stopped).toBe(true);
    expect(s.getState().status).toBe("stopped");
  });

  it("hands the located Silero VAD model to whisper-server", async () => {
    const startProcess = vi.fn(async () => handle);
    const s = service({
      locate: async () => ({
        ok: true,
        binaryPath: "/b",
        modelPath: "/m",
        modelId: "large-v3-turbo",
        vadModelPath: "/vad.bin",
      }),
      startProcess,
    });
    s.start("s1");
    await flush();
    await flush();
    expect(startProcess).toHaveBeenCalledWith(
      expect.objectContaining({ vadModelPath: "/vad.bin" }),
    );
  });

  it("logs the engine and model once the engine is ready, with no speech-gate field it does not have", async () => {
    const records: LogRecord[] = [];
    registerSink({ name: "transcription-ready-test", write: (r) => records.push(r) });
    try {
      const s = service();
      s.start("s1");
      await flush();
      await flush();
      expect(records.find((r) => r.event === "transcription.ready")?.fields).toEqual({
        engine: "local-parakeet",
        model: "large-v3-turbo",
        generation: 1,
      });
    } finally {
      clearSinks();
    }
  });

  it("ignores the child exit that stop() itself caused", async () => {
    const s = service();
    s.start("s1");
    await flush();
    await flush();
    await s.stop();
    handle.resolveExited(0);
    await flush();
    expect(s.getState()).toMatchObject({ status: "stopped", detail: null });
  });
});

describe("TranscriptionService observability", () => {
  let records: LogRecord[];
  beforeEach(() => {
    records = [];
    registerSink({ name: "transcription-observability-test", write: (r) => records.push(r) });
  });
  afterEach(() => clearSinks());

  it("logs fail() with its raw reason before anything is made friendly", async () => {
    const s = service({ maxRestarts: 0 });
    s.start("s1");
    await flush();
    await flush();
    handle.resolveExited(9);
    await flush();
    expect(records.find((r) => r.event === "transcription.failed")).toMatchObject({
      level: "error",
      fields: { cause: "crash-loop", reason: expect.stringContaining("exit code 9") },
    });
  });

  it("logs every failed decode with its channel, sequence and error", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run, channel: "mic", sequence: 4 }));
    await flush();
    c.rejectNext();
    await flush();
    await flush();
    expect(records.find((r) => r.event === "transcription.segmentFailed")).toMatchObject({
      level: "warn",
      fields: { channel: "mic", sequence: 4, consecutiveFailures: 1, cause: "http 500" },
    });
  });

  it("logs the echo filter's Dice score for a microphone turn, without its text", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run, channel: "mic", sequence: 0 }));
    await flush();
    c.resolveNext("hola a todos");
    await flush();
    await flush();
    expect(records.find((r) => r.event === "transcription.echoScored")?.fields).toEqual({
      isEcho: false,
      similarity: 0,
      words: 3,
    });
  });

  it("scores every decoded segment, kept or dropped, without its text", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    await flush();
    c.resolveNextWith({
      text: "hola a todos",
      language: "es",
      segments: [{ text: "hola a todos", meanTokenLogProb: -0.12 }],
    });
    await flush();
    await flush();
    expect(records.find((r) => r.event === "transcription.segmentScored")?.fields).toEqual({
      channel: "system",
      durationMs: 1_000,
      chars: 12,
      meanTokenLogProb: -0.12,
      kept: true,
      reason: null,
    });
  });

  it("clears the speaking channels when the engine fails, so no stale 'speech in progress' survives", async () => {
    const s = service({ maxRestarts: 0 });
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.reportCaptureState({
      sessionId: "s1",
      engineRunId: run,
      speakingChannels: ["mic"],
      captureErrors: { mic: null, system: null },
    });
    expect(s.getState().speakingChannels).toEqual(["mic"]);
    handle.resolveExited(1);
    await flush();
    expect(s.getState().speakingChannels).toEqual([]);
  });

  it("logs a lost generation and its restart", async () => {
    const s = service({ restartBackoffMs: [5, 5, 5] });
    s.start("s1");
    await flush();
    await flush();
    handle.resolveExited(1);
    await flush();
    expect(records.find((r) => r.event === "transcription.restarted")).toMatchObject({
      level: "warn",
      fields: { cause: "engine-crashed", attempt: 1, delayMs: 5 },
    });
  });
});

describe("TranscriptionService health (ADR-0035)", () => {
  const report = (engineRunId: string, over: Record<string, unknown> = {}) => ({
    sessionId: "s1",
    engineRunId,
    speakingChannels: [],
    captureErrors: { mic: null, system: null },
    running: true,
    channels: { mic: "live" as const, system: "live" as const },
    ...over,
  });

  it("is stopped with no session, starting while the first generation prepares, then live", async () => {
    const s = service();
    expect(s.getState().health.state).toBe("stopped");
    const run = s.start("s1").engineRunId;
    expect(s.getState().health.state).toBe("starting");
    await flush();
    await flush();
    // The engine is ready, but no frame has been reported yet.
    expect(s.getState().health.state).toBe("starting");
    reportLiveCapture(s, run);
    expect(s.getState().health).toMatchObject({ state: "live", reason: null, action: null });
  });

  it("is down with the download action when the model is missing", async () => {
    const s = service({
      locate: async () => ({
        ok: false,
        missing: [{ what: "model", expectedPath: "/m/encoder.int8.onnx" }],
        instructions: "download it",
      }),
    });
    s.start("s1");
    await flush();
    await flush();
    expect(s.getState().health).toMatchObject({
      state: "down",
      reason: "model-missing",
      action: "download-model",
    });
  });

  it("is down with engine-missing when the binary is missing", async () => {
    const s = service({
      locate: async () => ({
        ok: false,
        missing: [{ what: "binary", expectedPath: "/b" }],
        instructions: "run setup",
      }),
    });
    s.start("s1");
    await flush();
    await flush();
    expect(s.getState().health).toMatchObject({ state: "down", reason: "engine-missing" });
  });

  it("is down with mode-not-built for a mode no engine implements, instead of a thrown message", async () => {
    const s = service({ getTranscriptionMode: () => "gemini-live" });
    s.start("s1");
    await flush();
    await flush();
    expect(s.getState().health).toMatchObject({
      state: "down",
      reason: "mode-not-built",
      action: "open-settings",
    });
  });

  it("is down with the retry action when the engine exits and no restart is left", async () => {
    const s = service({ maxRestarts: 0 });
    s.start("s1");
    await flush();
    await flush();
    handle.resolveExited(1);
    await flush();
    expect(s.getState().health).toMatchObject({
      state: "down",
      reason: "crash-loop",
      action: "retry-engine",
    });
  });

  it("is degraded after a queue overflow, with what was lost, and decays to live after 60 s", async () => {
    const c = controlledPort();
    const s = service({ maxQueueDepth: 1 }, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    reportLiveCapture(s, run);
    for (let i = 0; i < 3; i += 1) s.submit(segment({ engineRunId: run, sequence: i }));
    expect(s.getState().health).toMatchObject({
      state: "degraded",
      reason: "falling-behind",
      lost: { segments: 1, ms: 1_000, lastAt: clock },
    });
    clock += 60_000;
    reportLiveCapture(s, run);
    tickHealth();
    expect(states.at(-1)?.health.state).toBe("live");
    expect(s.getState().health.lost.segments).toBe(1);
  });

  it("is degraded after a failed decode", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run }));
    await flush();
    c.rejectNext();
    await flush();
    await flush();
    expect(s.getState().health).toMatchObject({ state: "degraded", reason: "segment-failed" });
  });

  it("follows the capture owner's report: paused, then a lost input", async () => {
    const s = service();
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.reportCaptureState(report(run, { running: false, channels: { mic: "off", system: "off" } }));
    expect(s.getState().health.state).toBe("paused");
    s.reportCaptureState(report(run, { channels: { mic: "lost", system: "live" } }));
    expect(s.getState().health).toMatchObject({ state: "degraded", reason: "input-lost" });
  });

  it("marks the channels lost when the capture owner stops reporting for 3 s", async () => {
    const s = service();
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.reportCaptureState(report(run, { channels: { mic: "live", system: "off" } }));
    clock += 3_001;
    tickHealth();
    expect(states.at(-1)?.health).toMatchObject({
      state: "recovering",
      reason: "all-inputs-lost",
      channels: { mic: "lost", system: "off" },
    });
  });

  it("records the audio time of the last appended speech", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run, startedAt: 42_000, closedAt: 43_000 }));
    await flush();
    c.resolveNext("hello");
    await flush();
    await flush();
    expect(s.getState().health.lastSpeechAt).toBe(42_000);
  });

  it("logs every health transition, once", async () => {
    const records: LogRecord[] = [];
    registerSink({ name: "transcription-health-test", write: (r) => records.push(r) });
    try {
      const s = service();
      const run = s.start("s1").engineRunId;
      await flush();
      await flush();
      reportLiveCapture(s, run);
      s.getState();
      s.getState();
      const transitions = records
        .filter((r) => r.event === "transcription.health")
        .map((r) => r.fields?.["state"]);
      expect(transitions).toEqual(["starting", "live"]);
    } finally {
      clearSinks();
    }
  });

  it("stops ticking when the run stops", async () => {
    const s = service();
    s.start("s1");
    expect(healthTicks).toHaveLength(1);
    await s.stop();
    expect(healthTicks).toHaveLength(0);
  });
});

describe("TranscriptionService model selection", () => {
  /**
   * The test that proves the id is read *at start*, not once at
   * construction: it changes `getModelId`'s answer between two starts and
   * asserts the second run actually used the second value. A test that only
   * checked the first start would pass against the old, construction-time
   * `modelId: string` just as well.
   */
  it("asks for the model id when a session starts, using a later answer on a later start", async () => {
    const locateCalls: string[] = [];
    let modelId = "model-a";
    const s = service({
      getModelId: () => modelId,
      locate: async (_userData, id) => {
        locateCalls.push(id);
        return { ok: true, binaryPath: "/b", modelPath: "/m", modelId: id, vadModelPath: null };
      },
    });

    s.start("s1");
    await flush();
    await flush();
    expect(s.getState()).toMatchObject({ status: "ready", modelId: "model-a" });

    await s.stop();
    modelId = "model-b";
    currentSession = "s2";
    s.start("s2");
    await flush();
    await flush();

    expect(locateCalls).toEqual(["model-a", "model-b"]);
    expect(s.getState()).toMatchObject({ status: "ready", modelId: "model-b" });
  });

  it("reports the getter's live answer while no session has started", () => {
    let modelId = "model-a";
    const s = service({ getModelId: () => modelId });
    expect(s.getState().modelId).toBe("model-a");
    modelId = "model-b";
    expect(s.getState().modelId).toBe("model-b");
  });

  it("keeps reporting the model a running session started with, even if the selection changes mid-session", async () => {
    let modelId = "model-a";
    const s = service({ getModelId: () => modelId });
    s.start("s1");
    await flush();
    await flush();
    expect(s.getState().modelId).toBe("model-a");

    modelId = "model-b";
    expect(s.getState().modelId).toBe("model-a");
  });
});

describe("TranscriptionService queue and events", () => {
  it("queues segments submitted while preparing and processes them FIFO once ready, with speaker/t/durationMs from the segment", async () => {
    const c = controlledPort();
    let releaseReady!: () => void;
    const s = service(
      {
        startProcess: () =>
          new Promise((r) => {
            releaseReady = () => r(fakeHandle());
          }),
      },
      c.port,
    );
    const run = s.start("s1").engineRunId;
    // Let prepare() get past cleanup and locate so the spawn is the thing
    // pending; the run stays `preparing` until releaseReady() below.
    await flush();
    expect(s.submit(segment({ engineRunId: run, channel: "system", sequence: 0 })).accepted).toBe(
      true,
    );
    expect(
      s.submit(
        segment({
          engineRunId: run,
          channel: "mic",
          sequence: 0,
          startedAt: 12_000,
          closedAt: 13_000,
        }),
      ).accepted,
    ).toBe(true);
    expect(s.getState().queueDepth).toBe(2);
    releaseReady();
    await flush();
    await flush();
    expect(c.calls()).toBe(1);
    c.resolveNext("first");
    await flush();
    await flush();
    c.resolveNext("second");
    await flush();
    await flush();
    expect(appended).toEqual([
      { t: 10_000, kind: "speech", speaker: "them", text: "first", durationMs: 1_000 },
      { t: 12_000, kind: "speech", speaker: "me", text: "second", durationMs: 1_000 },
    ]);
    expect(s.getState()).toMatchObject({ queueDepth: 0, inFlight: false });
  });

  it("refuses invalid submissions with a reason and counts them", async () => {
    const s = service();
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    expect(s.submit(segment({ engineRunId: "other" }))).toMatchObject({
      accepted: false,
      reason: expect.stringContaining("run"),
    });
    expect(s.submit(segment({ engineRunId: run, sessionId: "s9" }))).toMatchObject({
      accepted: false,
      reason: expect.stringContaining("session"),
    });
    expect(
      s.submit(segment({ engineRunId: run, pcm16: new Uint8Array(3), endSample: 1 })),
    ).toMatchObject({ accepted: false, reason: expect.stringContaining("even") });
    expect(s.submit(segment({ engineRunId: run, endSample: 5 }))).toMatchObject({
      accepted: false,
      reason: expect.stringContaining("sample"),
    });
    expect(s.submit(segment({ engineRunId: run, closedAt: 12_000 }))).toMatchObject({
      accepted: false,
      reason: expect.stringContaining("duration"),
    });
    const tooLong = new Uint8Array((13 + 1) * 16000 * 2 + 2);
    expect(s.submit(segment({ engineRunId: run, pcm16: tooLong }))).toMatchObject({
      accepted: false,
      reason: expect.stringContaining("long"),
    });
    expect(s.submit(segment({ engineRunId: run, sequence: 7 })).accepted).toBe(true);
    expect(s.submit(segment({ engineRunId: run, sequence: 7 }))).toMatchObject({
      accepted: false,
      reason: expect.stringContaining("duplicate"),
    });
    expect(s.getState().droppedCount).toBe(6);
  });

  it("a one-second utterance closed 560 ms later passes duration validation", async () => {
    const s = service();
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    expect(
      s.submit(
        segment({ engineRunId: run, startedAt: 10_000, closedAt: 11_000, emittedAt: 11_560 }),
      ).accepted,
    ).toBe(true);
  });

  it("drops the oldest when the bound is exceeded and explains in detail", async () => {
    const c = controlledPort();
    const s = service({ maxQueueDepth: 2 }, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    // A refused submission is a drop too, but it is not the queue falling
    // behind — so it must not inflate the sentence that says the queue is.
    expect(s.submit({ nonsense: true }).accepted).toBe(false);
    for (let i = 0; i < 4; i += 1) s.submit(segment({ engineRunId: run, sequence: i }));
    await flush();
    // seq 0 in flight; 1,2 queued; 3 pushed 1 out.
    expect(s.getState()).toMatchObject({
      inFlight: true,
      queueDepth: 2,
      droppedCount: 2,
      detail: "Transcription is falling behind; 1 segment(s) dropped from the queue",
    });
  });

  it("flags a mic turn that echoes a recent them turn", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    const phrase = "we can ship on friday if the security review passes";
    s.submit(
      segment({
        engineRunId: run,
        channel: "system",
        sequence: 0,
        startedAt: 10_000,
        closedAt: 11_000,
      }),
    );
    s.submit(
      segment({
        engineRunId: run,
        channel: "mic",
        sequence: 0,
        startedAt: 14_000,
        closedAt: 15_000,
      }),
    );
    await flush();
    c.resolveNext(phrase);
    await flush();
    await flush();
    c.resolveNext(phrase);
    await flush();
    await flush();
    expect(appended[1]).toMatchObject({ speaker: "me", echo: true });
  });

  /**
   * One FIFO queue meant a mic copy that closed first was judged before the
   * system turn it echoes was known (spec P11). An overlapping system segment
   * now goes first, so "the system turn is known before the mic turn is
   * judged" holds without a second queue.
   */
  it("transcribes an overlapping system segment before a mic segment, so the echo is caught", async () => {
    const c = controlledPort();
    let releaseReady!: () => void;
    const s = service(
      {
        startProcess: () =>
          new Promise((r) => {
            releaseReady = () => r(fakeHandle());
          }),
      },
      c.port,
    );
    const run = s.start("s1").engineRunId;
    await flush();
    s.submit(
      segment({
        engineRunId: run,
        channel: "mic",
        sequence: 0,
        startedAt: 14_000,
        closedAt: 15_000,
      }),
    );
    s.submit(
      segment({
        engineRunId: run,
        channel: "system",
        sequence: 0,
        startedAt: 14_500,
        closedAt: 15_500,
      }),
    );
    releaseReady();
    await flush();
    await flush();
    const phrase = "we can ship on friday if the security review passes";
    c.resolveNext(phrase);
    await flush();
    await flush();
    c.resolveNext(phrase);
    await flush();
    await flush();
    expect(appended.map((e) => (e.kind === "speech" ? e.speaker : e.kind))).toEqual(["them", "me"]);
    expect(appended[1]).toMatchObject({ speaker: "me", echo: true });
  });

  it("keeps FIFO order when no system segment overlaps the mic one", async () => {
    const c = controlledPort();
    let releaseReady!: () => void;
    const s = service(
      {
        startProcess: () =>
          new Promise((r) => {
            releaseReady = () => r(fakeHandle());
          }),
      },
      c.port,
    );
    const run = s.start("s1").engineRunId;
    await flush();
    s.submit(
      segment({
        engineRunId: run,
        channel: "mic",
        sequence: 0,
        startedAt: 14_000,
        closedAt: 15_000,
      }),
    );
    s.submit(
      segment({
        engineRunId: run,
        channel: "system",
        sequence: 0,
        startedAt: 16_000,
        closedAt: 17_000,
      }),
    );
    releaseReady();
    await flush();
    await flush();
    c.resolveNext("first");
    await flush();
    await flush();
    c.resolveNext("second");
    await flush();
    await flush();
    expect(appended.map((e) => (e.kind === "speech" ? e.speaker : e.kind))).toEqual(["me", "them"]);
  });

  it("discards a result whose session is no longer current, and counts it", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run }));
    await flush();
    currentSession = "s2";
    c.resolveNext("late words");
    await flush();
    await flush();
    expect(appended).toEqual([]);
    expect(s.getState().droppedCount).toBe(1);
  });

  it("a hallucination-only result appends nothing but settles", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    await flush();
    const wait = s.waitForSettled({ mic: null, system: 0 }, 1_000);
    c.resolveNextWith({
      text: "[BLANK_AUDIO]",
      language: "en",
      segments: [{ text: "[BLANK_AUDIO]", meanTokenLogProb: undefined }],
    });
    await expect(wait).resolves.toEqual({ settled: true, pending: 0, cancelled: false });
    expect(appended).toEqual([]);
  });

  it("treats three consecutive transcription failures as a dead child and schedules a restart", async () => {
    const c = controlledPort();
    // The assertions read the recovering window before the restart, so the backoff must not
    // elapse during the flushes below; a few milliseconds did on a slow CI runner.
    const s = service({ restartBackoffMs: [60_000, 60_000, 60_000] }, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    const first = handle;
    for (let i = 0; i < 3; i += 1) {
      s.submit(segment({ engineRunId: run, sequence: i }));
      await flush();
      c.rejectNext();
      await flush();
      await flush();
    }
    expect(s.getState()).toMatchObject({ status: "preparing", droppedCount: 3 });
    expect(s.getState().health.state).toBe("recovering");
    expect(first.killed || first.stopped).toBe(true);
    // Accepted while recovering: the queue covers the backoff.
    expect(s.submit(segment({ engineRunId: run, sequence: 9 })).accepted).toBe(true);
    await s.stop();
  });
});

describe("TranscriptionService.waitForSettled (spec §7)", () => {
  it("resolves settled once work through the barrier is done, ignoring later sequences", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    s.submit(segment({ engineRunId: run, sequence: 1 }));
    await flush();
    const wait = s.waitForSettled({ mic: null, system: 0 }, 1_000);
    c.resolveNext("a");
    await flush();
    await flush();
    await expect(wait).resolves.toEqual({ settled: true, pending: 0, cancelled: false });
    expect(s.getState().inFlight).toBe(true); // seq 1 still running, never blocked the barrier
  });

  it("times out with the pending count", async () => {
    vi.useFakeTimers();
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await vi.advanceTimersByTimeAsync(1);
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    s.submit(segment({ engineRunId: run, sequence: 1 }));
    const wait = s.waitForSettled({ mic: null, system: 1 }, 3_000);
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(wait).resolves.toEqual({ settled: false, pending: 2, cancelled: false });
  });

  it("still times out when only part of the barrier has settled", async () => {
    vi.useFakeTimers();
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await vi.advanceTimersByTimeAsync(1);
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    s.submit(segment({ engineRunId: run, sequence: 1 }));
    expect(c.calls()).toBe(1);
    const wait = s.waitForSettled({ mic: null, system: 1 }, 3_000);
    // seq 0 settles, seq 1 stalls: the partial settle must not void the deadline.
    c.resolveNext("first");
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(wait).resolves.toEqual({ settled: false, pending: 1, cancelled: false });
  });

  it("still honours the caller's abort signal when only part of the barrier has settled", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    s.submit(segment({ engineRunId: run, sequence: 1 }));
    await flush();
    const controller = new AbortController();
    const wait = s.waitForSettled({ mic: null, system: 1 }, 10_000, controller.signal);
    c.resolveNext("first");
    await flush();
    await flush();
    controller.abort();
    await expect(wait).resolves.toEqual({ settled: false, pending: 1, cancelled: true });
  });

  it("resolves cancelled on stop()", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    const wait = s.waitForSettled({ mic: null, system: 0 }, 10_000);
    await s.stop();
    await expect(wait).resolves.toMatchObject({ settled: false, cancelled: true });
  });

  it("resolves immediately when the barrier has no outstanding work (empty flush)", async () => {
    const s = service();
    s.start("s1");
    await flush();
    await flush();
    await expect(s.waitForSettled({ mic: null, system: null }, 100)).resolves.toEqual({
      settled: true,
      pending: 0,
      cancelled: false,
    });
  });
});

describe("TranscriptionService supervision (ADR-0036)", () => {
  /** Every spawn gets its own handle and its own port, so a test can crash one generation and drive the next. */
  function supervised(over: Partial<TranscriptionServiceDeps> = {}) {
    const handles: Array<ReturnType<typeof fakeHandle>> = [];
    const ports: Array<ReturnType<typeof controlledPort>> = [];
    const startProcess = vi.fn(async () => {
      const h = fakeHandle();
      handles.push(h);
      return h;
    });
    const s = service({
      startProcess,
      createPort: () => {
        const p = controlledPort();
        ports.push(p);
        return p.port;
      },
      restartBackoffMs: [5, 5, 5],
      ...over,
    });
    return { s, handles, ports, startProcess };
  }
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const settleAll = async () => {
    for (let i = 0; i < 4; i += 1) await flush();
  };

  it("restarts a child that exits after readiness, keeping the run, the queue and the in-flight segment", async () => {
    const { s, handles, ports, startProcess } = supervised();
    const run = s.start("s1").engineRunId;
    await settleAll();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    s.submit(segment({ engineRunId: run, sequence: 1 }));
    await flush();
    expect(ports[0]!.calls()).toBe(1);

    handles[0]!.resolveExited(1);
    await flush();
    expect(s.getState()).toMatchObject({ engineRunId: run, status: "preparing", queueDepth: 2 });
    expect(s.getState().health).toMatchObject({ state: "recovering", reason: "engine-crashed" });

    await vi.waitFor(() => expect(s.getState().status).toBe("ready"), { interval: 1 });
    expect(startProcess).toHaveBeenCalledTimes(2);
    expect(s.getState()).toMatchObject({ status: "ready", engineRunId: run });
    await vi.waitFor(() => expect(ports[1]!.calls()).toBe(1), { interval: 1 });
    ports[1]!.resolveNext("first");
    await settleAll();
    ports[1]!.resolveNext("second");
    await settleAll();
    expect(appended.map((e) => (e.kind === "speech" ? e.text : ""))).toEqual(["first", "second"]);
    reportLiveCapture(s, run);
    expect(s.getState().health.state).toBe("live");
  });

  /**
   * A crashing child usually closes its socket a moment before Node sees the
   * process exit. The decode's rejection then lands first, and used to drop
   * the segment as `decode-failed` before the exit watcher could hand it back
   * (review finding 7).
   */
  it("hands back a segment whose decode failed because the child died, even when the socket error comes first", async () => {
    const { s, handles, ports } = supervised({ exitGraceMs: 50 });
    const run = s.start("s1").engineRunId;
    await settleAll();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    await flush();
    expect(ports[0]!.calls()).toBe(1);

    ports[0]!.rejectNext(); // the socket error...
    await flush();
    handles[0]!.resolveExited(1); // ...then the exit

    await vi.waitFor(() => expect(ports[1]?.calls()).toBe(1), { interval: 1 });
    ports[1]!.resolveNext("said once");
    await settleAll();
    expect(appended.map((e) => (e.kind === "speech" ? e.text : ""))).toEqual(["said once"]);
    expect(s.getState()).toMatchObject({ droppedCount: 0 });
    expect(s.getState().health.lost.segments).toBe(0);
  });

  it("still drops a decode that failed while the child stayed alive", async () => {
    const { s, ports } = supervised({ exitGraceMs: 10 });
    const run = s.start("s1").engineRunId;
    await settleAll();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    await flush();
    ports[0]!.rejectNext();
    await vi.waitFor(() => expect(s.getState().droppedCount).toBe(1), { interval: 1 });
    expect(s.getState().status).toBe("ready");
  });

  it("drops a segment that is in flight for a second crash, instead of crash-looping on it", async () => {
    const { s, handles } = supervised();
    const run = s.start("s1").engineRunId;
    await settleAll();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    await flush();
    handles[0]!.resolveExited(1);
    await vi.waitFor(() => expect(s.getState().status).toBe("preparing"), { interval: 1 });
    // Retried once, on the new generation.
    await vi.waitFor(() => expect(s.getState().status).toBe("ready"), { interval: 1 });
    await vi.waitFor(() => expect(s.getState().inFlight).toBe(true), { interval: 1 });
    handles[1]!.resolveExited(1);
    await flush();
    expect(s.getState()).toMatchObject({ queueDepth: 0, inFlight: false, droppedCount: 1 });
    expect(s.getState().health.lost.segments).toBe(1);
  });

  it("gives up loudly on the fourth restart within five minutes", async () => {
    const { s, handles } = supervised();
    s.start("s1");
    await settleAll();
    for (let i = 0; i < 3; i += 1) {
      handles[i]!.resolveExited(1);
      clock += 1_000;
      await vi.waitFor(() => expect(handles).toHaveLength(i + 2), { interval: 1 });
      await vi.waitFor(() => expect(s.getState().status).toBe("ready"), { interval: 1 });
    }
    handles[3]!.resolveExited(1);
    await flush();
    expect(s.getState().health).toMatchObject({
      state: "down",
      reason: "crash-loop",
      action: "retry-engine",
    });
  });

  it("forgets restarts older than the five-minute window", async () => {
    const { s, handles } = supervised();
    s.start("s1");
    await settleAll();
    for (let i = 0; i < 4; i += 1) {
      handles[i]!.resolveExited(1);
      clock += 2 * 60_000;
      await vi.waitFor(() => expect(handles).toHaveLength(i + 2), { interval: 1 });
      await vi.waitFor(() => expect(s.getState().status).toBe("ready"), { interval: 1 });
    }
    expect(s.getState().status).toBe("ready");
  });

  it("aborts a decode that outlives its deadline and counts it as a failure", async () => {
    const records: LogRecord[] = [];
    registerSink({ name: "deadline-test", write: (r) => records.push(r) });
    try {
      const { s } = supervised({ decodeDeadline: () => 5 });
      const run = s.start("s1").engineRunId;
      await settleAll();
      s.submit(segment({ engineRunId: run, sequence: 0 }));
      await vi.waitFor(() => expect(s.getState().droppedCount).toBe(1), { interval: 1 });
      expect(s.getState().inFlight).toBe(false);
      expect(records.find((r) => r.event === "transcription.segmentFailed")?.fields).toMatchObject({
        cause: "decode-timeout",
      });
    } finally {
      clearSinks();
    }
  });

  it("kills and restarts a child after two timeouts in a row — a wedge, not a crash", async () => {
    const { s, handles, startProcess } = supervised({
      decodeDeadline: () => 5,
      restartBackoffMs: [60, 60, 60],
    });
    const run = s.start("s1").engineRunId;
    await settleAll();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    s.submit(segment({ engineRunId: run, sequence: 1 }));
    await vi.waitFor(() => expect(handles[0]!.killed).toBe(true), { interval: 1 });
    expect(s.getState().health).toMatchObject({ state: "recovering", reason: "engine-wedged" });
    await vi.waitFor(() => expect(startProcess).toHaveBeenCalledTimes(2), { interval: 1 });
    await vi.waitFor(() => expect(s.getState().status).toBe("ready"), { interval: 1 });
  });

  it("uses the spec's deadline: 4 s plus half the audio, capped at 10 s", () => {
    expect(decodeDeadlineMs(2_000)).toBe(5_000);
    expect(decodeDeadlineMs(12_000)).toBe(10_000);
  });

  it("retry() from down starts a new generation in the same run", async () => {
    const { s, handles, startProcess } = supervised({ maxRestarts: 0 });
    const run = s.start("s1").engineRunId;
    await settleAll();
    handles[0]!.resolveExited(1);
    await flush();
    expect(s.getState().health.state).toBe("down");

    expect(s.retry()).toBe(true);
    expect(s.getState().health.state).toBe("recovering");
    await settleAll();
    expect(startProcess).toHaveBeenCalledTimes(2);
    expect(s.getState()).toMatchObject({ status: "ready", engineRunId: run });
    expect(s.submit(segment({ engineRunId: run, sequence: 0 })).accepted).toBe(true);
  });

  it("retries a model-missing session on its own once the model arrives, and nothing else", async () => {
    let missing = true;
    const { s, startProcess } = supervised({
      locate: async () =>
        missing
          ? {
              ok: false,
              missing: [{ what: "model", expectedPath: "/m" }],
              instructions: "download it",
            }
          : { ok: true, binaryPath: "/b", modelPath: "/m", modelId: "x", vadModelPath: null },
    });
    const run = s.start("s1").engineRunId;
    await settleAll();
    expect(s.retryIfDown("engine-crashed")).toBe(false);
    missing = false;
    expect(s.retryIfDown("model-missing")).toBe(true);
    await settleAll();
    expect(startProcess).toHaveBeenCalledTimes(1);
    expect(s.getState().status).toBe("ready");
    reportLiveCapture(s, run);
    expect(s.getState().health.state).toBe("live");
  });

  it("keeps an Ask's waiter across a restart and resolves it when the new generation settles", async () => {
    const { s, handles, ports } = supervised();
    const run = s.start("s1").engineRunId;
    await settleAll();
    s.submit(segment({ engineRunId: run, sequence: 0 }));
    await flush();
    const waiting = s.waitForSettled({ mic: null, system: 0 }, 1_000);
    handles[0]!.resolveExited(1);
    await vi.waitFor(() => expect(ports[1]?.calls()).toBe(1), { interval: 1 });
    ports[1]!.resolveNext("after the restart");
    await expect(waiting).resolves.toEqual({ settled: true, pending: 0, cancelled: false });
  });

  it("stop() during a restart's backoff spawns nothing and reaps nothing twice", async () => {
    const { s, handles, startProcess } = supervised({ restartBackoffMs: [30, 30, 30] });
    s.start("s1");
    await settleAll();
    handles[0]!.resolveExited(1);
    await flush();
    await s.stop();
    await wait(40);
    await settleAll();
    expect(startProcess).toHaveBeenCalledTimes(1);
    expect(s.getState().status).toBe("stopped");
  });
});

describe("TranscriptionService gap events (ADR-0037)", () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const gaps = () => appended.filter((e) => e.kind === "gap");

  it("writes a dropped segment as a gap with the segment's own audio times", async () => {
    const c = controlledPort();
    const s = service({ maxQueueDepth: 1, gapCoalesceMs: 5 }, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run, sequence: 0, startedAt: 10_000, closedAt: 11_000 }));
    s.submit(segment({ engineRunId: run, sequence: 1, startedAt: 20_000, closedAt: 21_000 }));
    s.submit(segment({ engineRunId: run, sequence: 2, startedAt: 30_000, closedAt: 31_000 }));
    await vi.waitFor(() => expect(gaps()).toHaveLength(1), { interval: 2 });
    expect(gaps()[0]).toEqual({
      t: 20_000,
      kind: "gap",
      channel: "system",
      durationMs: 1_000,
      reason: "queue-overflow",
    });
  });

  it("writes a failed decode as decode-failed", async () => {
    const c = controlledPort();
    const s = service({ gapCoalesceMs: 5 }, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run, channel: "mic", startedAt: 5_000, closedAt: 6_000 }));
    await flush();
    c.rejectNext();
    await vi.waitFor(() => expect(gaps()).toHaveLength(1), { interval: 2 });
    expect(gaps()[0]).toMatchObject({
      t: 5_000,
      channel: "mic",
      durationMs: 1_000,
      reason: "decode-failed",
    });
  });

  it("coalesces adjacent gaps on a channel into one event, and keeps channels apart", async () => {
    const c = controlledPort();
    // A wide window: the adjacent system gaps must still be pending when the next
    // one arrives, and each `fail` below costs several real event-loop ticks that
    // a loaded runner can stretch past a few tens of milliseconds.
    const s = service({ gapCoalesceMs: 500, consecutiveFailureLimit: 10 }, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    const fail = async (channel: "mic" | "system", sequence: number, startedAt: number) => {
      s.submit(
        segment({ engineRunId: run, channel, sequence, startedAt, closedAt: startedAt + 1_000 }),
      );
      await flush();
      c.rejectNext();
      await flush();
      await flush();
    };
    await fail("system", 0, 10_000);
    await fail("system", 1, 11_500); // starts 0.5 s after the last one ended
    await fail("mic", 0, 12_000);
    await fail("system", 2, 30_000); // far from the others: its own gap
    await wait(600);
    expect(gaps()).toEqual([
      { t: 10_000, kind: "gap", channel: "system", durationMs: 2_500, reason: "decode-failed" },
      { t: 12_000, kind: "gap", channel: "mic", durationMs: 1_000, reason: "decode-failed" },
      { t: 30_000, kind: "gap", channel: "system", durationMs: 1_000, reason: "decode-failed" },
    ]);
  });

  it("writes audio refused while the engine is down as engine-down", async () => {
    const s = service({ maxRestarts: 0, gapCoalesceMs: 5 });
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    handle.resolveExited(1);
    await flush();
    const refused = s.submit(segment({ engineRunId: run, startedAt: 40_000, closedAt: 41_000 }));
    expect(refused.accepted).toBe(false);
    await vi.waitFor(() => expect(gaps()).toHaveLength(1), { interval: 2 });
    expect(gaps()[0]).toMatchObject({ t: 40_000, durationMs: 1_000, reason: "engine-down" });
  });

  it("records the input gaps the capture owner reports", async () => {
    const s = service({ gapCoalesceMs: 5 });
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.reportCaptureState({
      sessionId: "s1",
      engineRunId: run,
      speakingChannels: [],
      captureErrors: { mic: null, system: null },
      gaps: [{ channel: "mic", startMs: 50_000, endMs: 58_000, reason: "input-lost" }],
    });
    await vi.waitFor(() => expect(gaps()).toHaveLength(1), { interval: 2 });
    expect(gaps()[0]).toEqual({
      t: 50_000,
      kind: "gap",
      channel: "mic",
      durationMs: 8_000,
      reason: "input-lost",
    });
  });

  it("writes pending gaps when the run stops instead of losing them", async () => {
    const c = controlledPort();
    const s = service({ gapCoalesceMs: 10_000 }, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run }));
    await flush();
    c.rejectNext();
    await flush();
    await flush();
    expect(gaps()).toHaveLength(0);
    await s.stop();
    await flush();
    expect(gaps()).toHaveLength(1);
  });
});

describe("TranscriptionService.drain — Stop keeps the last words (spec D10)", () => {
  it("resolves as soon as everything accepted has settled", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run }));
    await flush();
    const started = Date.now();
    const draining = s.drain(3_000);
    c.resolveNext("the last words");
    await expect(draining).resolves.toEqual({ settled: true, pending: 0 });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(appended).toContainEqual(expect.objectContaining({ text: "the last words" }));
  });

  it("gives up after its limit and writes what is left as a session-closed gap", async () => {
    const c = controlledPort();
    const s = service({ gapCoalesceMs: 10_000 }, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    s.submit(segment({ engineRunId: run, sequence: 0, startedAt: 10_000, closedAt: 11_000 }));
    s.submit(segment({ engineRunId: run, sequence: 1, startedAt: 11_500, closedAt: 12_500 }));
    await flush();

    await expect(s.drain(20)).resolves.toEqual({ settled: false, pending: 2 });
    await s.stop();
    await flush();
    expect(appended.filter((e) => e.kind === "gap")).toEqual([
      { t: 10_000, kind: "gap", channel: "system", durationMs: 2_500, reason: "session-closed" },
    ]);
  });

  it("returns at once when nothing is running", async () => {
    const s = service();
    await expect(s.drain(3_000)).resolves.toEqual({ settled: true, pending: 0 });
  });
});

describe("TranscriptionService live captions", () => {
  /** What each preview and final carries in its first sample, so a port call says whose it was. */
  const TAG = { mic: 1, system: 2, final: 9 } as const;

  /** Appends and caption broadcasts in the order they happened. */
  let timeline: string[];
  let updates: LiveCaptionUpdate[];
  let captionsOn: boolean;
  let records: LogRecord[];

  beforeEach(() => {
    vi.useFakeTimers();
    timeline = [];
    updates = [];
    captionsOn = true;
    records = [];
    registerSink({ name: "transcription-captions-test", write: (r) => records.push(r) });
  });
  afterEach(() => clearSinks());

  const settle = () => vi.advanceTimersByTimeAsync(0);

  async function ready(over: Partial<TranscriptionServiceDeps> = {}) {
    const c = controlledPort();
    const calls: number[] = [];
    const port: TranscriptionPort = {
      transcribe: (wav, signal) => {
        calls.push(wav[44]!);
        return c.port.transcribe(wav, signal);
      },
    };
    const s = service(
      {
        getLiveCaptions: () => captionsOn,
        onCaption: (update) => {
          updates.push(update);
          timeline.push(`${update.channel}:${update.caption?.text ?? "removed"}`);
        },
        appendAndBroadcast: async (e) => {
          appended.push(e);
          timeline.push(e.kind === "speech" ? `append:${e.text}` : `append:${e.kind}`);
        },
        ...over,
      },
      port,
    );
    const run = s.start("s1").engineRunId;
    await settle();
    expect(s.getState().status).toBe("ready");
    return { s, run, c, calls };
  }

  const preview = (run: string, over: Partial<CaptionPreview> = {}): CaptionPreview => {
    const channel = over.channel ?? "mic";
    return {
      sessionId: "s1",
      engineRunId: run,
      channel,
      sequence: 0,
      startedAt: 10_000,
      endedAt: 10_800,
      pcm16: new Uint8Array(25_600).fill(TAG[channel]),
      ...over,
    };
  };

  const final = (run: string, channel: CaptureChannel = "system", sequence = 0): SubmittedSegment =>
    segment({
      engineRunId: run,
      channel,
      sequence,
      pcm16: new Uint8Array(32_000).fill(TAG.final),
    });

  /** A caption on screen for `channel`: one preview offered and answered. */
  async function shown(
    harness: Awaited<ReturnType<typeof ready>>,
    text = "so far",
    over: Partial<CaptionPreview> = {},
  ) {
    expect(harness.s.submitPreview(preview(harness.run, over)).accepted).toBe(true);
    harness.c.resolveNext(text);
    await settle();
    expect(updates.at(-1)?.caption?.text).toBe(text);
  }

  const removals = () => updates.filter((u) => u.caption === null);

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  function previewDiarizer(previewVoiceId: LiveDiarizerPort["previewVoiceId"]) {
    const calls: Array<{
      channel: "mic" | "system";
      pcm16: Uint8Array;
      sampleRate: number;
      durationMs: number;
      signal: AbortSignal | undefined;
    }> = [];
    let currentSession: string | null = null;
    const diarizer: LiveDiarizerPort = {
      currentSessionId: () => currentSession,
      onSessionStarted: (sessionId) => {
        currentSession = sessionId;
      },
      extractForFinal: async () => new Float32Array([1, 0, 0, 0]),
      assign: (channel) => (channel === "me" ? "me:1" : "them:1"),
      hasWaitingFinal: () => false,
      previewVoiceId: (channel, pcm16, sampleRate, durationMs, signal) => {
        calls.push({ channel, pcm16, sampleRate, durationMs, signal });
        return previewVoiceId(channel, pcm16, sampleRate, durationMs, signal);
      },
    };
    return { diarizer, calls };
  }

  it("broadcasts caption text immediately without waiting for previewVoice", async () => {
    const voice = deferred<VoiceId | null>();
    const { diarizer, calls } = previewDiarizer(() => voice.promise);
    const h = await ready({ liveDiarizer: diarizer });

    h.s.submitPreview(preview(h.run, { endedAt: 11_400 }));
    h.c.resolveNext("so far");
    await settle();

    expect(updates.at(-1)?.caption).toMatchObject({ text: "so far" });
    expect(updates.at(-1)?.caption?.voiceId).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ channel: "mic", sampleRate: 16_000, durationMs: 1_400 });
    expect(calls[0]!.pcm16.byteLength).toBe(25_600);
    expect(calls[0]!.signal?.aborted).toBe(false);

    voice.resolve(null);
    await settle();
    expect(updates.at(-1)?.caption?.voiceId).toBeUndefined();
  });

  it("rebroadcasts a late previewVoice with the newest caption text and keeps the 3 s expiry intact", async () => {
    const voice = deferred<VoiceId | null>();
    const { diarizer, calls } = previewDiarizer(() => voice.promise);
    const h = await ready({ liveDiarizer: diarizer });

    await shown(h, "older words", { endedAt: 11_400 });
    await vi.advanceTimersByTimeAsync(100);
    await shown(h, "newest words", { endedAt: 11_400 });
    expect(calls).toHaveLength(1); // still the one lookup for this sequence

    await vi.advanceTimersByTimeAsync(400);
    voice.resolve("me:1");
    await settle();

    expect(updates.at(-1)?.caption).toEqual({
      sequence: 0,
      startedAt: 10_000,
      text: "newest words",
      voiceId: "me:1",
    });

    await vi.advanceTimersByTimeAsync(2_599);
    expect(removals()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(removals()).toHaveLength(1);
  });

  it("keeps a sequence's voiceId across later text updates without rerunning previewVoice", async () => {
    const { diarizer, calls } = previewDiarizer(async () => "me:1");
    const h = await ready({ liveDiarizer: diarizer });

    await shown(h, "first words", { endedAt: 11_400 });
    expect(updates.at(-1)?.caption?.voiceId).toBe("me:1");
    expect(calls).toHaveLength(1);

    await shown(h, "first words more", { endedAt: 11_400 });
    expect(calls).toHaveLength(1);
    expect(updates.filter((u) => u.caption !== null).map((u) => u.caption)).toEqual([
      { sequence: 0, startedAt: 10_000, text: "first words" },
      { sequence: 0, startedAt: 10_000, text: "first words", voiceId: "me:1" },
      { sequence: 0, startedAt: 10_000, text: "first words more", voiceId: "me:1" },
    ]);
  });

  it("never calls previewVoice for an echo-flagged preview", async () => {
    const sentence = "we should ship the report before friday";
    const { diarizer, calls } = previewDiarizer(async () => "me:1");
    const h = await ready({ liveDiarizer: diarizer });

    h.s.submit(final(h.run, "system", 0));
    h.c.resolveNext(sentence);
    await settle();
    await settle();

    h.s.submitPreview(preview(h.run, { startedAt: 10_000, endedAt: 11_400 }));
    h.c.resolveNext(sentence);
    await settle();

    expect(updates).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("drops a stale previewVoice silently after clear, finalSettled, session change, or a newer sequence", async () => {
    {
      const voice = deferred<VoiceId | null>();
      const { diarizer } = previewDiarizer(() => voice.promise);
      const h = await ready({ liveDiarizer: diarizer });
      await shown(h, "before clear", { endedAt: 11_400 });
      captionsOn = false;
      h.s.applyLiveCaptionsSetting();
      const before = updates.length;
      voice.resolve("me:1");
      await settle();
      expect(updates.slice(before).some((u) => u.caption?.voiceId)).toBe(false);
      captionsOn = true;
      await h.s.stop();
    }
    {
      const voice = deferred<VoiceId | null>();
      const { diarizer } = previewDiarizer(() => voice.promise);
      const h = await ready({ liveDiarizer: diarizer });
      await shown(h, "before final", { endedAt: 11_400 });
      h.s.submit(final(h.run, "mic", 0));
      h.c.resolveNext("before final done");
      await settle();
      await settle();
      const before = updates.length;
      voice.resolve("me:1");
      await settle();
      expect(updates.slice(before).some((u) => u.caption?.voiceId)).toBe(false);
      await h.s.stop();
    }
    {
      const voice = deferred<VoiceId | null>();
      const { diarizer } = previewDiarizer(() => voice.promise);
      const h = await ready({ liveDiarizer: diarizer });
      await shown(h, "before session change", { endedAt: 11_400 });
      currentSession = "s2";
      const before = updates.length;
      voice.resolve("me:1");
      await settle();
      expect(updates.slice(before).some((u) => u.caption?.voiceId)).toBe(false);
      currentSession = "s1";
      await h.s.stop();
    }
    {
      const voices = [deferred<VoiceId | null>(), deferred<VoiceId | null>()];
      let index = 0;
      const { diarizer, calls } = previewDiarizer(() => voices[index++]!.promise);
      const h = await ready({ liveDiarizer: diarizer });
      await shown(h, "sequence zero", { endedAt: 11_400 });
      await shown(h, "sequence one", { sequence: 1, endedAt: 11_400 });
      expect(calls).toHaveLength(2);
      expect(calls[0]!.signal?.aborted).toBe(true);
      const before = updates.length;
      voices[0]!.resolve("me:1");
      await settle();
      expect(updates.slice(before).some((u) => u.caption?.voiceId)).toBe(false);
      voices[1]!.resolve(null);
      await settle();
      await h.s.stop();
    }
  });

  it("gives a final its speaker while a preview embedding runs and stalls new previews", async () => {
    const extractionCalls: Array<{
      pcm16: Int16Array;
      resolve: (embedding: Float32Array | null) => void;
    }> = [];
    const createPort = vi.fn(
      (): SpeakerEmbeddingPort => ({
        extract: (pcm16) =>
          new Promise((resolve) => {
            extractionCalls.push({ pcm16, resolve });
          }),
      }),
    );
    const diarizer = new LiveDiarizer({
      modelPath: "/tmp/campplus.onnx",
      enabled: () => true,
      createPort,
    });
    const h = await ready({ liveDiarizer: diarizer });
    expect(diarizer.assign("me", new Float32Array([1, 0, 0, 0]), 2_000)).toBe("me:1");

    await shown(h, "live words", { endedAt: 11_400 });
    expect(extractionCalls).toHaveLength(1);
    expect(extractionCalls[0]!.pcm16).toHaveLength(12_800); // the preview owns the worker

    h.s.submit(final(h.run, "mic", 0));
    expect(diarizer.hasWaitingFinal()).toBe(true);
    expect(extractionCalls).toHaveLength(1); // final waits in the priority slot
    await expect(
      diarizer.previewVoiceId("mic", new Uint8Array(25_600), 16_000, 1_400),
    ).resolves.toBeNull();
    expect(extractionCalls).toHaveLength(1);

    // The preview finishes first; the waiting final then gets the worker.
    extractionCalls[0]!.resolve(new Float32Array([1, 0, 0, 0]));
    await settle();
    expect(extractionCalls).toHaveLength(2);

    extractionCalls[1]!.resolve(new Float32Array([1, 0, 0, 0]));
    h.c.resolveNext("final words");
    await settle();
    await settle();

    expect(appended.find((event) => event.kind === "speech")).toMatchObject({
      text: "final words",
      voiceId: "me:1",
    });
    expect(createPort).toHaveBeenCalledTimes(1);
    await h.s.stop();
  });

  it("decodes the open segment and broadcasts it, without appending anything", async () => {
    const h = await ready();

    await shown(h, "hello there");

    expect(updates).toEqual([
      {
        sessionId: "s1",
        channel: "mic",
        caption: { sequence: 0, startedAt: 10_000, text: "hello there" },
      },
    ]);
    expect(appended).toEqual([]);
  });

  it("a final starts at once while a preview is running, and both complete", async () => {
    const h = await ready();
    h.s.submitPreview(preview(h.run));
    expect(h.calls).toEqual([TAG.mic]);

    h.s.submit(final(h.run, "system"));
    expect(h.calls).toEqual([TAG.mic, TAG.final]);

    h.c.resolveNext("still talking");
    h.c.resolveNext("a whole sentence");
    await settle();

    expect(timeline).toEqual(["mic:still talking", "append:a whole sentence"]);
    expect(h.s.getState()).toMatchObject({ inFlight: false, queueDepth: 0, droppedCount: 0 });
  });

  it("never starts a preview with a final queued, in flight, or an Ask waiting", async () => {
    const h = await ready();
    h.s.submit(final(h.run, "system", 0));
    h.s.submit(final(h.run, "system", 1));
    const ask = h.s.waitForSettled({ mic: null, system: 1 }, 10_000);

    expect(h.s.submitPreview(preview(h.run)).accepted).toBe(true);
    expect(h.calls).toEqual([TAG.final]); // one in flight, one queued, an Ask waiting

    h.c.resolveNext("first");
    await settle();
    expect(h.calls).toEqual([TAG.final, TAG.final]); // nothing queued, one in flight

    h.c.resolveNext("second");
    await settle();
    await expect(ask).resolves.toMatchObject({ settled: true });
    expect(h.calls).toEqual([TAG.final, TAG.final, TAG.mic]);
  });

  it("discards a late preview of a closed segment and keeps the caption until its final is appended", async () => {
    const h = await ready();
    await shown(h, "hello");
    h.s.submitPreview(preview(h.run));
    h.s.submit(final(h.run, "mic", 0));

    h.c.resolveNext("hello wor"); // the preview, answering after its final was accepted
    await settle();
    expect(timeline).toEqual(["mic:hello"]);

    h.c.resolveNext("hello world");
    await settle();
    expect(timeline).toEqual(["mic:hello", "append:hello world", "mic:removed"]);
    expect(h.s.submitPreview(preview(h.run)).accepted).toBe(false);
  });

  it("discards a preview that lands after the session changed", async () => {
    const h = await ready();
    h.s.submitPreview(preview(h.run));

    currentSession = "s2";
    h.c.resolveNext("old call");
    await settle();

    expect(updates).toEqual([]);
  });

  it("keeps a caption of the next segment when an older final settles", async () => {
    const h = await ready();
    h.s.submit(final(h.run, "mic", 0));
    h.c.resolveNext("done");
    await settle();
    await shown(h, "next one", { sequence: 2 });

    // Same channel, an earlier segment than the one on screen.
    h.s.submit(final(h.run, "mic", 1));
    h.c.resolveNext("older");
    await settle();

    expect(removals()).toEqual([]);
  });

  type Harness = Awaited<ReturnType<typeof ready>>;
  const endings: [string, Partial<TranscriptionServiceDeps>, (h: Harness) => unknown][] = [
    [
      "an empty final",
      {},
      (h) => {
        h.s.submit(final(h.run, "mic"));
        h.c.resolveNextWith({ text: "", language: "en", segments: [] });
      },
    ],
    [
      "a filtered final",
      {},
      (h) => {
        h.s.submit(final(h.run, "mic"));
        h.c.resolveNextWith({
          text: "thank you",
          language: "en",
          segments: [{ text: "thank you", meanTokenLogProb: -3 }],
        });
      },
    ],
    [
      "a failed final",
      {},
      (h) => {
        h.s.submit(final(h.run, "mic"));
        h.c.rejectNext();
      },
    ],
    [
      "an overflowed final",
      { maxQueueDepth: 1 },
      (h) => {
        h.s.submit(final(h.run, "system", 0));
        h.s.submit(final(h.run, "mic", 0));
        h.s.submit(final(h.run, "system", 1));
      },
    ],
    [
      "pause",
      {},
      (h) =>
        h.s.reportCaptureState({
          sessionId: "s1",
          engineRunId: h.run,
          speakingChannels: [],
          captureErrors: { mic: null, system: null },
          running: false,
        }),
    ],
    ["stop", {}, (h) => h.s.stop()],
    ["an engine failure that ends the run", { maxRestarts: 0 }, () => handle.resolveExited(1)],
    ["a lost engine generation", {}, () => handle.resolveExited(1)],
    [
      "the setting turning off",
      {},
      (h) => {
        captionsOn = false;
        h.s.applyLiveCaptionsSetting();
      },
    ],
  ];

  it.each(endings)("removes the caption on %s", async (_name, over, end) => {
    const h = await ready(over);
    await shown(h);

    await end(h);
    await settle();

    expect(removals()).toEqual([{ sessionId: "s1", channel: "mic", caption: null }]);
  });

  it("expires a caption 3 s after its last update once nothing is coming to replace it", async () => {
    const h = await ready();
    const speaking = (speakingChannels: CaptureChannel[]) =>
      h.s.reportCaptureState({
        sessionId: "s1",
        engineRunId: h.run,
        speakingChannels,
        captureErrors: { mic: null, system: null },
      });
    speaking(["mic"]);
    await shown(h);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(removals()).toEqual([]); // still speaking

    speaking([]);
    expect(removals()).toEqual([]); // the report alone removes nothing
    // The final follows that report: the full wait starts over, whatever was left of it.
    await vi.advanceTimersByTimeAsync(2_999);
    expect(removals()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(removals()).toHaveLength(1);

    await shown(h, "again");
    await vi.advanceTimersByTimeAsync(2_999);
    expect(removals()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(removals()).toHaveLength(2);
  });

  it("refuses a preview after a pause reported without channels", async () => {
    const h = await ready();
    h.s.reportCaptureState({
      sessionId: "s1",
      engineRunId: h.run,
      speakingChannels: [],
      captureErrors: { mic: null, system: null },
      running: false,
    });

    expect(h.s.submitPreview(preview(h.run)).accepted).toBe(false);
  });

  it.each([
    ["timeouts", () => vi.advanceTimersByTimeAsync(2_000)],
    [
      "failures",
      (h: Harness) => {
        h.c.rejectNext();
        return settle();
      },
    ],
  ])(
    "turns previews off after two %s, leaving the engine's own counters alone, until the next generation",
    async (_name, fail) => {
      const h = await ready({ startProcess: async () => (handle = fakeHandle()) });
      const before = h.s.getState();

      for (let i = 0; i < 2; i += 1) {
        expect(h.s.submitPreview(preview(h.run)).accepted).toBe(true);
        await fail(h);
      }

      expect(h.s.submitPreview(preview(h.run)).accepted).toBe(false);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(h.calls).toHaveLength(2);
      expect(appended).toEqual([]); // no gap
      expect(h.s.getState()).toMatchObject({
        status: "ready",
        droppedCount: 0,
        detail: null,
        health: { state: before.health.state, lost: { segments: 0 } },
      });
      expect(records.filter((r) => r.event === "transcription.restarted")).toEqual([]);

      handle.resolveExited(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(h.s.getState().status).toBe("ready");
      expect(h.s.submitPreview(preview(h.run)).accepted).toBe(true);
      expect(h.calls).toHaveLength(3);
    },
  );

  it("alternates channels, rests twice the decode time, and runs what arrived during the rest", async () => {
    const h = await ready();
    h.s.submitPreview(preview(h.run, { channel: "mic" }));
    h.s.submitPreview(preview(h.run, { channel: "system" }));
    h.s.submitPreview(preview(h.run, { channel: "mic" }));
    expect(h.calls).toEqual([TAG.mic]); // one decode at a time

    clock += 100;
    h.c.resolveNext("a");
    await vi.advanceTimersByTimeAsync(199);
    expect(h.calls).toEqual([TAG.mic]);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.calls).toEqual([TAG.mic, TAG.system]); // both waiting: the other channel

    h.s.submitPreview(preview(h.run, { channel: "system" }));
    clock += 50;
    h.c.resolveNext("b");
    await vi.advanceTimersByTimeAsync(100);
    expect(h.calls).toEqual([TAG.mic, TAG.system, TAG.mic]);

    h.c.resolveNext("c");
    await settle();
    expect(h.calls).toEqual([TAG.mic, TAG.system, TAG.mic, TAG.system]);
  });

  it("never broadcasts an echo or a low-confidence preview, and never logs caption text", async () => {
    const h = await ready();
    const sentence = "we should ship the report before friday";
    h.s.submit(final(h.run, "system", 0));
    h.c.resolveNext(sentence);
    await settle();

    h.s.submitPreview(preview(h.run, { startedAt: 10_500, endedAt: 11_300 }));
    h.c.resolveNext(sentence); // the microphone hearing the speakers
    await settle();
    h.s.submitPreview(preview(h.run));
    h.c.resolveNextWith({
      text: "thank you",
      language: "en",
      segments: [{ text: "thank you", meanTokenLogProb: -3 }],
    });
    await settle();
    expect(updates).toEqual([]);

    await shown(h, "a caption nobody logs", { channel: "system", sequence: 1 });

    expect(appended).toHaveLength(1);
    expect(records.map((r) => JSON.stringify(r)).join("\n")).not.toContain("caption nobody");
    expect(records.filter((r) => r.event.startsWith("transcription.echo"))).toHaveLength(0);
    expect(records.filter((r) => r.event === "transcription.segmentScored")).toHaveLength(1);
  });

  it("checks a microphone preview against the system caption still on screen", async () => {
    const h = await ready();
    const sentence = "we should ship the report before friday";
    await shown(h, sentence, { channel: "system" });

    h.s.submitPreview(preview(h.run, { startedAt: 10_500, endedAt: 11_300 }));
    h.c.resolveNext(sentence);
    await settle();

    expect(updates.map((u) => u.channel)).toEqual(["system"]);
  });

  it("refuses a preview with the setting off and never calls the port", async () => {
    captionsOn = false;
    const h = await ready();

    expect(h.s.submitPreview(preview(h.run)).accepted).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(h.calls).toEqual([]);
    expect(updates).toEqual([]);
  });

  it("refuses a preview of a stale run, another session, or paused capture", async () => {
    const h = await ready();
    expect(h.s.submitPreview(preview("gone")).accepted).toBe(false);
    expect(h.s.submitPreview(preview(h.run, { sessionId: "s2" })).accepted).toBe(false);
    h.s.reportCaptureState({
      sessionId: "s1",
      engineRunId: h.run,
      speakingChannels: [],
      captureErrors: { mic: null, system: null },
      running: false,
      channels: { mic: "off", system: "off" },
    });
    expect(h.s.submitPreview(preview(h.run)).accepted).toBe(false);
    expect(h.calls).toEqual([]);
    expect(h.s.getState().droppedCount).toBe(0);
  });

  it("logs each final's queue wait, decode time and time to append, and the previews as numbers", async () => {
    const h = await ready();
    h.s.submitPreview(preview(h.run));
    clock += 80;
    h.c.resolveNext("so far");
    await settle();
    await vi.advanceTimersByTimeAsync(160);

    h.s.submit(final(h.run, "system", 0));
    h.s.submit(final(h.run, "mic", 0));
    clock += 300;
    h.c.resolveNext("theirs");
    await settle();
    clock += 200;
    h.c.resolveNext("mine");
    await settle();

    const latency = records.filter((r) => r.event === "transcription.latency");
    expect(latency.map((r) => r.fields)).toEqual([
      expect.objectContaining({
        channel: "system",
        queueWaitMs: 0,
        decodeMs: 300,
        appendedMs: clock - 200 - 11_560,
        previews: 0,
        previewDecodeMs: 0,
      }),
      expect.objectContaining({
        channel: "mic",
        queueWaitMs: 300,
        decodeMs: 200,
        previews: 1,
        previewDecodeMs: 80,
      }),
    ]);
  });
});

describe("TranscriptionService Stage A live diarization (ADR-0096)", () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  function fakeDiarizer(over: Partial<LiveDiarizerPort> = {}) {
    const starts: Array<{ sessionId: string; existingNextIndex: unknown }> = [];
    const assigned: Array<{ channel: string; embedding: Float32Array; durationMs: number }> = [];
    let currentSession: string | null = null;
    const diarizer: LiveDiarizerPort = {
      currentSessionId: () => currentSession,
      onSessionStarted: (sessionId, existingNextIndex) => {
        starts.push({ sessionId, existingNextIndex });
        currentSession = sessionId;
      },
      extractForFinal: async () => new Float32Array([1, 0, 0, 0]),
      assign: (channel, embedding, durationMs) => {
        assigned.push({ channel, embedding, durationMs });
        return channel === "me" ? "me:1" : "them:1";
      },
      hasWaitingFinal: () => false,
      previewVoiceId: async () => null,
      ...over,
    };
    return { diarizer, starts, assigned };
  }

  async function ready(over: Partial<TranscriptionServiceDeps> = {}, port?: TranscriptionPort) {
    const controlled = controlledPort();
    const s = service({ ...over }, port ?? controlled.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    expect(s.getState().status).toBe("ready");
    return { s, run, c: controlled };
  }

  it("passes the continued session's existing voice indices and assigns the returned voiceId", async () => {
    const { diarizer, starts, assigned } = fakeDiarizer();
    const existingVoiceIndex = vi.fn(() => ({ them: 3 }));
    const { s, run, c } = await ready({ liveDiarizer: diarizer, existingVoiceIndex });

    expect(starts).toEqual([{ sessionId: "s1", existingNextIndex: { them: 3 } }]);
    expect(existingVoiceIndex).toHaveBeenCalledWith("s1");

    s.submit(segment({ engineRunId: run, channel: "system", sequence: 0 }));
    await flush();
    c.resolveNext("hello there");
    await vi.waitFor(() => expect(appended).toHaveLength(1), { interval: 1 });

    expect(appended[0]).toMatchObject({
      kind: "speech",
      speaker: "them",
      text: "hello there",
      voiceId: "them:1",
    });
    expect(assigned).toHaveLength(1);
    expect(assigned[0]).toMatchObject({ channel: "them", durationMs: 1_000 });
  });

  it("appends without a voiceId when the embedding misses the 150 ms post-Parakeet cap", async () => {
    const embedding = deferred<Float32Array | null>();
    const { diarizer, assigned } = fakeDiarizer({
      extractForFinal: () => embedding.promise,
    });
    const { s, run, c } = await ready({ liveDiarizer: diarizer });

    s.submit(segment({ engineRunId: run, channel: "system", sequence: 0 }));
    await flush();
    c.resolveNext("slow voice");
    const resolvedAt = performance.now();
    await vi.waitFor(() => expect(appended).toHaveLength(1), { interval: 1 });
    const addedWaitMs = performance.now() - resolvedAt;

    expect(addedWaitMs).toBeLessThanOrEqual(250);
    expect(appended[0]).toMatchObject({ kind: "speech", text: "slow voice" });
    expect(appended.filter((event) => event.kind === "speech")[0]!.voiceId).toBeUndefined();
    expect(assigned).toEqual([]);

    // A late embedding is ignored: no second append, no late voiceId mutation.
    embedding.resolve(new Float32Array([1, 0, 0, 0]));
    await flush();
    expect(appended).toHaveLength(1);
    expect(appended.filter((event) => event.kind === "speech")[0]!.voiceId).toBeUndefined();
  });

  it("re-checks the session after awaiting the embedding and drops a stale final", async () => {
    const embedding = deferred<Float32Array | null>();
    const { diarizer, assigned } = fakeDiarizer({
      extractForFinal: () => embedding.promise,
    });
    const { s, run, c } = await ready({ liveDiarizer: diarizer });

    s.submit(segment({ engineRunId: run, channel: "system", sequence: 0 }));
    await flush();
    c.resolveNext("hello there");
    await flush();
    // The session changes while the final is still awaiting its embedding.
    currentSession = "s2";
    embedding.resolve(new Float32Array([1, 0, 0, 0]));
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(assigned).toEqual([]);
    expect(appended).toEqual([]);
  });

  it("re-checks run invalidation after awaiting the embedding and drops a stale final", async () => {
    const embedding = deferred<Float32Array | null>();
    const { diarizer, assigned } = fakeDiarizer({
      extractForFinal: () => embedding.promise,
    });
    const { s, run, c } = await ready({ liveDiarizer: diarizer });

    s.submit(segment({ engineRunId: run, channel: "system", sequence: 0 }));
    await flush();
    c.resolveNext("hello there");
    await flush();
    await s.stop();
    embedding.resolve(new Float32Array([1, 0, 0, 0]));
    await flush();

    expect(assigned).toEqual([]);
    expect(appended.filter((event) => event.kind === "speech")).toEqual([]);
  });

  it("re-checks the engine generation after awaiting the embedding and drops a stale final", async () => {
    const embedding = deferred<Float32Array | null>();
    const { diarizer, assigned } = fakeDiarizer({
      extractForFinal: () => embedding.promise,
    });
    const { s, run, c } = await ready({ liveDiarizer: diarizer, maxRestarts: 0 });

    s.submit(segment({ engineRunId: run, channel: "system", sequence: 0 }));
    await flush();
    c.resolveNext("hello there");
    await flush();
    handle.resolveExited(1);
    await vi.waitFor(() => expect(s.getState().status).toBe("error"), { interval: 1 });
    embedding.resolve(new Float32Array([1, 0, 0, 0]));
    await flush();

    expect(assigned).toEqual([]);
    expect(appended.filter((event) => event.kind === "speech")).toEqual([]);
  });

  it("leaves echo-flagged mic turns without a voiceId and never calls assign", async () => {
    const sentence = "we should ship the report before friday";
    const { diarizer, assigned } = fakeDiarizer();
    const { s, run, c } = await ready({ liveDiarizer: diarizer });

    s.submit(segment({ engineRunId: run, channel: "system", sequence: 0 }));
    await flush();
    c.resolveNext(sentence);
    await vi.waitFor(() => expect(appended).toHaveLength(1), { interval: 1 });
    await flush();
    await flush();

    s.submit(
      segment({
        engineRunId: run,
        channel: "mic",
        sequence: 0,
        startedAt: 10_500,
        closedAt: 11_300,
        pcm16: new Uint8Array(25_600),
      }),
    );
    await flush();
    c.resolveNext(sentence);
    await vi.waitFor(() => expect(appended).toHaveLength(2), { interval: 1 });

    expect(appended[1]).toMatchObject({ kind: "speech", speaker: "me", echo: true });
    expect(appended.filter((event) => event.kind === "speech")[1]!.voiceId).toBeUndefined();
    // Only the system turn was assigned; the echo-flagged mic turn never called assign.
    expect(assigned.filter((entry) => entry.channel === "me")).toEqual([]);
    expect(assigned).toHaveLength(1);
  });

  it("shrinks the post-Parakeet wait to zero once 250 ms elapsed from decode start", async () => {
    const pendingEmbedding = deferred<Float32Array | null>();
    let extraction = 0;
    const { diarizer, assigned } = fakeDiarizer({
      extractForFinal: () => {
        extraction += 1;
        return extraction === 1
          ? Promise.resolve(new Float32Array([1, 0, 0, 0]))
          : pendingEmbedding.promise;
      },
    });
    const { s, run, c } = await ready({ liveDiarizer: diarizer });

    // An already-resolved embedding still lands immediately at the zero wait.
    s.submit(segment({ engineRunId: run, channel: "system", sequence: 0 }));
    await flush();
    clock += 250;
    c.resolveNext("first turn");
    const firstResolvedAt = performance.now();
    await vi.waitFor(() => expect(appended).toHaveLength(1), { interval: 1 });
    expect(performance.now() - firstResolvedAt).toBeLessThan(100);
    expect(appended[0]).toMatchObject({
      kind: "speech",
      text: "first turn",
      voiceId: "them:1",
    });
    expect(assigned).toHaveLength(1);
    await flush();
    await flush();

    // A pending embedding is dropped immediately rather than waited on.
    s.submit(segment({ engineRunId: run, channel: "system", sequence: 1 }));
    await flush();
    clock += 400;
    c.resolveNext("second turn");
    const secondResolvedAt = performance.now();
    await vi.waitFor(() => expect(appended).toHaveLength(2), { interval: 1 });
    expect(performance.now() - secondResolvedAt).toBeLessThan(100);
    expect(appended[1]).toMatchObject({ kind: "speech", text: "second turn" });
    expect(appended.filter((event) => event.kind === "speech")[1]!.voiceId).toBeUndefined();
    expect(assigned).toHaveLength(1);
    pendingEmbedding.resolve(null);
    await flush();
  });

  it("calls existingVoiceIndex only when switching to a new session", async () => {
    const { diarizer, starts } = fakeDiarizer();
    const existingVoiceIndex = vi.fn((_sessionId: string) => ({ them: 2 }));
    const { s } = await ready({ liveDiarizer: diarizer, existingVoiceIndex });

    expect(existingVoiceIndex).toHaveBeenCalledTimes(1);
    expect(starts).toEqual([{ sessionId: "s1", existingNextIndex: { them: 2 } }]);

    await s.stop();
    s.start("s1");
    await flush();
    await flush();
    expect(existingVoiceIndex).toHaveBeenCalledTimes(1);
    expect(starts.at(-1)).toEqual({ sessionId: "s1", existingNextIndex: undefined });

    await s.stop();
    s.start("s2");
    await flush();
    await flush();
    expect(existingVoiceIndex).toHaveBeenCalledTimes(2);
    expect(existingVoiceIndex).toHaveBeenLastCalledWith("s2");
    expect(starts.at(-1)).toEqual({ sessionId: "s2", existingNextIndex: { them: 2 } });
  });

  it("keeps added wait p95 <= 250 ms across 20 simulated finals with mixed embeddings", async () => {
    // Same distribution the brief asks for: mostly instant, some within the
    // cap, two slower than the 150 ms post-Parakeet window.
    const delays = Array.from({ length: 20 }, (_, index) =>
      index < 14 ? 0 : index < 18 ? 40 : 400,
    );
    let extraction = 0;
    const { diarizer } = fakeDiarizer({
      extractForFinal: () =>
        new Promise((resolve) => {
          const delay = delays[extraction] ?? 0;
          extraction += 1;
          setTimeout(() => resolve(new Float32Array([1, 0, 0, 0])), delay);
        }),
    });
    const port: TranscriptionPort = {
      transcribe: async () => ({
        text: "hello",
        language: "en",
        segments: [{ text: "hello", meanTokenLogProb: undefined }],
      }),
    };
    const events: SessionEvent[] = [];
    const appendedTimes: number[] = [];
    const s = service(
      {
        liveDiarizer: diarizer,
        appendAndBroadcast: async (event) => {
          events.push(event);
          appendedTimes.push(performance.now());
        },
      },
      port,
    );
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();

    const waits: number[] = [];
    const speechCount = () => events.filter((event) => event.kind === "speech").length;
    for (let index = 0; index < 20; index += 1) {
      const before = speechCount();
      const startedAt = performance.now();
      s.submit(
        segment({
          engineRunId: run,
          channel: "system",
          sequence: index,
          startedAt: 10_000 + index * 2_000,
          closedAt: 11_000 + index * 2_000,
        }),
      );
      await vi.waitFor(() => expect(speechCount()).toBe(before + 1), { interval: 1 });
      waits.push(performance.now() - startedAt);
    }

    const sorted = [...waits].sort((a, b) => a - b);
    const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1]!;
    const voiced = events.filter((event) => event.kind === "speech" && event.voiceId);
    // The last two finals exceeded the cap: they appended promptly without a voice.
    expect(voiced).toHaveLength(18);
    expect(speechCount()).toBe(20);
    expect(appendedTimes).toHaveLength(20);
    console.log(`Stage A added-wait p95 across 20 finals: ${p95.toFixed(1)} ms`);
    expect(p95).toBeLessThanOrEqual(250);
  });
});
