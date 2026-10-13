import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogRecord } from "@shared/types/log";
import { clearSinks, registerSink } from "../observability/log";
import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import type {
  TranscriptionPort,
  TranscriptionResponse,
} from "@invisible-assistant/overlay-core/transcription-port";
import type { SubmittedSegment, TranscriptionEngineState } from "@shared/types";
import { TranscriptionService, type TranscriptionServiceDeps } from "./transcription-service";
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
    stop: async () => {
      handle.stopped = true;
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
    ...over,
  });
}
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  appended = [];
  states = [];
  currentSession = "s1";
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

  it("goes to error when the child exits after readiness, and stops accepting", async () => {
    const s = service();
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    expect(s.getState().status).toBe("ready");
    handle.resolveExited(1);
    await flush();
    expect(s.getState()).toMatchObject({
      status: "error",
      detail: "The transcription engine stopped unexpectedly (exit code 1)",
    });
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
    const s = service();
    s.start("s1");
    await flush();
    await flush();
    handle.resolveExited(9);
    await flush();
    expect(records.find((r) => r.event === "transcription.failed")).toMatchObject({
      level: "error",
      fields: { reason: "The transcription engine stopped unexpectedly (exit code 9)" },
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
    const s = service();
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

  it("goes to error after three consecutive transcription failures and stops accepting", async () => {
    const c = controlledPort();
    const s = service({}, c.port);
    const run = s.start("s1").engineRunId;
    await flush();
    await flush();
    for (let i = 0; i < 3; i += 1) {
      s.submit(segment({ engineRunId: run, sequence: i }));
      await flush();
      c.rejectNext();
      await flush();
      await flush();
    }
    expect(s.getState()).toMatchObject({ status: "error", droppedCount: 3 });
    expect(handle.stopped).toBe(true);
    expect(s.submit(segment({ engineRunId: run, sequence: 9 })).accepted).toBe(false);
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
