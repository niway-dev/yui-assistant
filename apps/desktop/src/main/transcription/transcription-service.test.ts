import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogRecord } from "@shared/types/log";
import { clearSinks, registerSink } from "../observability/log";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import type {
  TranscriptionPort,
  TranscriptionResponse,
} from "@invisible-assistant/overlay-core/transcription-port";
import type { SubmittedSegment, TranscriptionEngineState } from "@shared/types";
import {
  decodeDeadlineMs,
  TranscriptionService,
  type TranscriptionServiceDeps,
} from "./transcription-service";
import type { EngineProcessHandle } from "./engine-process";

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

function service(over: Partial<TranscriptionServiceDeps> = {}, port?: TranscriptionPort) {
  handle = fakeHandle();
  return new TranscriptionService({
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
afterEach(() => {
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
