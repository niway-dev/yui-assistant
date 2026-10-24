import { installFakeApi } from "@renderer/test/fake-api";
import type { CaptureFrameListener } from "@renderer/features/capture/capture-engine";
import type {
  CallAudioBeginPartInput,
  CallAudioEndPartInput,
  CallAudioWriteInput,
} from "@shared/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCallRecorder, type CallRecorderDeps } from "./call-recorder";
import type { RecorderPipeline } from "./opus-mka-pipeline";

const STARTED_AT = 1_000_000;
const FRAME = new Float32Array(320).fill(0.5);

function rig(audioMode: "both" | "microphone" = "both", partIndex?: number) {
  let now = STARTED_AT;
  let listener: CaptureFrameListener | null = null;
  let tick: (() => void) | null = null;
  const calls: string[] = [];
  const begun: CallAudioBeginPartInput[] = [];
  const writes: CallAudioWriteInput[] = [];
  const ended: CallAudioEndPartInput[] = [];
  const encoded: { track: number; samples: number; silent: boolean }[] = [];
  let pending = 0;
  let headerWrite: ((position: number, bytes: Uint8Array) => Promise<void>) | null = null;
  const pipeline: RecorderPipeline = {
    sampleRate: 16_000,
    encode: (track, samples) => encoded.push({ track, samples: samples.length, silent: false }),
    encodeSilence: (track, count) => encoded.push({ track, samples: count, silent: true }),
    pendingSamples: () => pending,
    error: () => null,
    finish: async () => {
      calls.push("finish");
      await headerWrite?.(0, new Uint8Array([0x1a]));
    },
    abort: async () => {},
  };
  const deps: Partial<CallRecorderDeps> & Pick<CallRecorderDeps, "onFrame"> = {
    api: {
      beginPart: async (input) => {
        calls.push("beginPart");
        begun.push(input);
        return { partIndex: 0 };
      },
      write: async (input) => {
        writes.push(input);
      },
      endPart: async (input) => {
        calls.push("endPart");
        ended.push(input);
      },
    },
    onFrame: (l) => {
      listener = l;
      return () => {
        listener = null;
      };
    },
    now: () => now,
    chooseEncoder: async () => ({
      sampleRate: 16_000,
      config: { codec: "opus", sampleRate: 16_000, numberOfChannels: 1 },
    }),
    createPipeline: async (options) => {
      headerWrite = options.write;
      return pipeline;
    },
    setInterval: (fn) => {
      tick = fn;
      return 1;
    },
    clearInterval: () => {
      tick = null;
    },
  };
  const recorder = createCallRecorder(
    {
      sessionId: "s1",
      startedAt: STARTED_AT,
      audioMode,
      ...(partIndex !== undefined ? { partIndex } : {}),
    },
    deps,
  );
  return {
    recorder,
    calls,
    begun,
    writes,
    ended,
    encoded,
    setPending: (samples: number) => {
      pending = samples;
    },
    advance: (ms: number) => {
      now += ms;
    },
    frame: (channel: "mic" | "system", sessionMs: number) =>
      listener?.(channel, FRAME, STARTED_AT + sessionMs),
    tick: () => tick?.(),
    listening: () => listener !== null,
  };
}

beforeEach(() => {
  installFakeApi();
});

describe("call recorder", () => {
  it("begins the call's own part for a resumed call, so main writes part-2 and not a second part-1", async () => {
    const r = rig("both", 1);
    await r.recorder.start();
    expect(r.begun[0]).toMatchObject({ sessionId: "s1", startedAt: STARTED_AT, partIndex: 1 });
  });

  it("leaves the part index to main for a call never resumed", async () => {
    const r = rig();
    await r.recorder.start();
    expect(r.begun[0]).not.toHaveProperty("partIndex");
  });

  it("opens a part with one track per captured channel, me before them", async () => {
    const r = rig();
    expect(await r.recorder.start()).toBe(true);
    expect(r.begun[0]).toMatchObject({
      sessionId: "s1",
      startedAt: STARTED_AT,
      sampleRate: 16_000,
      tracks: [
        { track: "me", source: "mic" },
        { track: "them", source: "system" },
      ],
    });
    expect(r.recorder.getState()).toBe("recording");
  });

  it("records only the microphone track for a microphone-only session", async () => {
    const r = rig("microphone");
    await r.recorder.start();
    expect(r.begun[0]!.tracks.map((t) => t.track)).toEqual(["me"]);
    r.frame("system", 0);
    expect(r.encoded).toEqual([]);
  });

  it("writes nothing to disk when this runtime has no Opus encoder", async () => {
    const api = { beginPart: vi.fn(), write: vi.fn(), endPart: vi.fn() };
    const recorder = createCallRecorder(
      { sessionId: "s1", startedAt: STARTED_AT, audioMode: "both" },
      { onFrame: () => () => {}, chooseEncoder: async () => null, api },
    );
    expect(await recorder.start()).toBe(false);
    expect(recorder.getState()).toBe("failed");
    await recorder.stop();
    expect(api.beginPart).not.toHaveBeenCalled();
    expect(api.write).not.toHaveBeenCalled();
    expect(api.endPart).not.toHaveBeenCalled();
  });

  it("routes mic frames to track 0 and call frames to track 1, padded from zero", async () => {
    const r = rig();
    await r.recorder.start();
    r.frame("mic", 0);
    r.frame("system", 500);
    expect(r.encoded).toEqual([
      { track: 0, samples: 320, silent: false },
      { track: 1, samples: 500 * 16, silent: true },
      { track: 1, samples: 320, silent: false },
    ]);
  });

  it("drops frames instead of queueing without bound when the encoder falls behind", async () => {
    const r = rig("microphone");
    await r.recorder.start();
    r.frame("mic", 0);
    r.setPending(16_000 * 6);
    r.frame("mic", 20);
    expect(r.encoded).toHaveLength(1);
  });

  it("finishes the file and ends the part before stop resolves, with the timeline length", async () => {
    const r = rig();
    await r.recorder.start();
    r.frame("mic", 0);
    r.frame("mic", 20);
    r.frame("system", 0);
    await r.recorder.stop();

    expect(r.calls).toEqual(["beginPart", "finish", "endPart"]);
    expect(r.ended[0]).toMatchObject({ sessionId: "s1", partIndex: 0, durationMs: 40 });
    // The shorter track was padded to the same length.
    expect(r.encoded.at(-1)).toEqual({ track: 1, samples: 320, silent: true });
    expect(r.recorder.getState()).toBe("stopped");
    expect(r.listening()).toBe(false);
  });

  it("holds the muxer's header until the part exists, so no byte is written to nowhere", async () => {
    const r = rig("microphone");
    await r.recorder.start();
    await r.recorder.stop();
    expect(r.writes.find((w) => w.file === "audio")).toMatchObject({ partIndex: 0, position: 0 });
  });

  it("writes interleaved peaks at increasing positions every second tick", async () => {
    const r = rig();
    await r.recorder.start();
    r.frame("mic", 0);
    r.frame("system", 0);
    r.tick();
    expect(r.writes.filter((w) => w.file === "peaks")).toEqual([]);
    r.tick();
    await Promise.resolve();
    await Promise.resolve();
    const peaks = r.writes.filter((w) => w.file === "peaks");
    expect(peaks).toHaveLength(1);
    expect(peaks[0]).toMatchObject({ position: 0 });
    expect([...peaks[0]!.bytes]).toEqual([64, 64]);
  });

  it("records a pause as a paused gap and ignores frames while paused", async () => {
    const r = rig("microphone");
    await r.recorder.start();
    r.frame("mic", 0);
    r.advance(1_000);
    r.recorder.pause();
    expect(r.recorder.getState()).toBe("paused");
    r.frame("mic", 1_000);
    expect(r.encoded).toHaveLength(1);
    r.advance(4_000);
    r.recorder.resume();
    r.frame("mic", 5_000);
    await r.recorder.stop();

    expect(r.ended[0]!.gaps).toEqual([
      { track: null, startMs: 1_000, endMs: 5_000, reason: "paused" },
    ]);
  });

  it("pads a silent track while the call goes on, so peaks keep flowing", async () => {
    const r = rig();
    await r.recorder.start();
    r.advance(10_000);
    r.tick();
    expect(r.encoded).toEqual([
      { track: 0, samples: 7_000 * 16, silent: true },
      { track: 1, samples: 7_000 * 16, silent: true },
    ]);
  });
});
