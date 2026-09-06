import { floatTo16BitPcm } from "@invisible-assistant/overlay-core/audio-math";
import { DEFAULT_VAD_CONFIG } from "@invisible-assistant/overlay-core/vad";
import { installFakeApi } from "@renderer/test/fake-api";
import { SEGMENT_SAMPLE_RATE, type ReplayFixture } from "@shared/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCaptureEngine, type CaptureEngine, type CaptureEngineDeps } from "./capture-engine";

// The worklet is loaded by URL in production (Vite emits a separate bundle
// for it). There is no worklet scope under jsdom, and the engine's default
// `createTap` is replaced by the harness anyway — so the URL import only
// needs to resolve to a string.
vi.mock("./pcm-tap.worklet?worker&url", () => ({ default: "worklet.js" }));

const loud = new Float32Array(320).fill(DEFAULT_VAD_CONFIG.onsetRmsThreshold * 2);
const quiet = new Float32Array(320).fill(0);

function fakeStream(): MediaStream {
  return {
    getTracks: () => [],
    getAudioTracks: () => [],
    getVideoTracks: () => [],
    removeTrack: () => {},
  } as unknown as MediaStream;
}

function fakeAudioContext(onClose: () => void): AudioContext {
  return {
    sampleRate: 16000,
    close: async () => onClose(),
    createAnalyser: () => ({
      fftSize: 1024,
      getFloatTimeDomainData: (a: Float32Array) => a.fill(0.2),
      disconnect: () => {},
    }),
    createMediaStreamSource: () => ({ connect: () => {} }),
  } as unknown as AudioContext;
}

/**
 * A capture engine wired to fake taps, so a test can hand it exact frames.
 *
 * The clock advances by one frame duration for every frame a tap delivers —
 * the same relationship a real 20 ms tap has with wall-clock time. A frozen
 * clock would make the engine's audio timestamps (derived from sample
 * positions counted forward from the clock origin, never from a late
 * `Date.now()`) run ahead of the wall clock, so `emittedAt >= closedAt`
 * could never hold no matter how the engine behaved.
 */
function harness(overrides: Partial<CaptureEngineDeps> = {}, replayFixtures?: ReplayFixture[]) {
  const state = installFakeApi({
    currentSession: { sessionId: "s1", profileSlug: "interview" },
    ...(replayFixtures ? { replayFixtures } : {}),
  });
  const taps: Record<string, (frame: Float32Array) => void> = {};
  /** The raw callbacks, so `tick` can hand both channels a frame at the same instant. */
  const rawTaps: Record<string, (frame: Float32Array) => void> = {};
  const closed = { contexts: 0 };
  let tapCount = 0;
  let nowMs = 100_000;
  const engine = createCaptureEngine({
    api: window.api,
    createAudioContext: () =>
      fakeAudioContext(() => {
        closed.contexts += 1;
      }),
    loadWorklet: async () => {},
    createTap: (_ctx, _stream, onFrame) => {
      const channel = tapCount === 0 ? "mic" : "system";
      rawTaps[channel] = onFrame;
      taps[channel] = (frame) => {
        nowMs += DEFAULT_VAD_CONFIG.frameDurationMs;
        onFrame(frame);
      };
      tapCount += 1;
      // Disconnecting really does take the callback out of service, so a test
      // can tell a released tap from a live one.
      return {
        disconnect: () => {
          delete taps[channel];
          delete rawTaps[channel];
        },
      };
    },
    acquireMic: async () => fakeStream(),
    acquireSystem: async () => fakeStream(),
    now: () => nowMs,
    meterIntervalMs: 100,
    ...overrides,
  });
  return {
    state,
    engine,
    taps,
    closed,
    /** Moves the fake wall clock without delivering a frame — a device that took a while to open. */
    clock: {
      advance: (ms: number) => {
        nowMs += ms;
      },
    },
    /**
     * One 20 ms instant of wall clock, delivered to both channels at once —
     * the only way to express "the same acoustic moment reached both taps",
     * which per-channel `taps[...]` calls cannot (each one advances the clock).
     */
    tick: (mic: Float32Array | null, system: Float32Array | null) => {
      nowMs += DEFAULT_VAD_CONFIG.frameDurationMs;
      if (mic) rawTaps["mic"]?.(mic);
      if (system) rawTaps["system"]?.(system);
    },
  };
}

const flushMicrotasks = () => new Promise((r) => setTimeout(r, 0));

/** A promise plus its resolver, so a test can decide exactly when an await returns. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => {};
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const SESSION = { sessionId: "s1", engineRunId: "run" };
const RUN = { audioMode: "both", captureDisplayId: null, session: SESSION } as const;

describe("captureEngine", () => {
  let engine: CaptureEngine;
  afterEach(() => engine?.stop());

  it("feeds frames through the VAD and submits a closed segment with channel, sequence, samples and audio times", async () => {
    const h = harness();
    engine = h.engine;
    await engine.start({
      audioMode: "both",
      captureDisplayId: null,
      session: { sessionId: "s1", engineRunId: "run" },
    });

    for (let i = 0; i < 50; i += 1) h.taps["system"]!(loud); // 1 s of voice
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1)
      h.taps["system"]!(quiet);
    await flushMicrotasks();

    expect(h.state.submittedSegments).toHaveLength(1);
    const s = h.state.submittedSegments[0]!;
    expect(s).toMatchObject({
      sessionId: "s1",
      engineRunId: "run",
      channel: "system",
      sequence: 0,
      endReason: "silence",
      sampleRate: 16000,
    });
    expect(s.endSample - s.startSample).toBe(s.pcm16.byteLength / 2);
    expect(s.closedAt - s.startedAt).toBeCloseTo(((s.endSample - s.startSample) / 16000) * 1000, 0);
    expect(s.emittedAt).toBeGreaterThanOrEqual(s.closedAt);
  });

  /**
   * The two channels only become comparable if the same frame index means the
   * same instant on both. Anchoring each channel's clock when its *rig* is
   * built does not achieve that: the system stream is acquired after the
   * microphone's, so the two anchors are taken hundreds of milliseconds apart
   * and every cross-channel comparison inherits that offset — which is what
   * silently disabled D23's backward-only echo window in Phase 11's manual
   * session (a microphone turn stamped 727 ms *before* the identical system
   * turn). The anchor is one origin per engine run instead, read in `start()`
   * before anything is acquired and shared by every rig of that run.
   */
  it("stamps the same frame index with the same time on both channels, however far apart their devices opened", async () => {
    let advance = (_ms: number): void => {};
    const h = harness({
      acquireSystem: async () => {
        advance(700); // a system stream that took 700 ms to open
        return fakeStream();
      },
    });
    advance = h.clock.advance;
    engine = h.engine;
    await engine.start(RUN);

    // One acoustic timeline, both channels: every tick is one 20 ms instant
    // that reaches both taps.
    for (let i = 0; i < 50; i += 1) h.tick(loud, loud);
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1)
      h.tick(quiet, quiet);
    await flushMicrotasks();

    const mic = h.state.submittedSegments.find((s) => s.channel === "mic");
    const system = h.state.submittedSegments.find((s) => s.channel === "system");
    expect(mic).toBeDefined();
    expect(system).toBeDefined();
    // Same audio, same frames — so the same sample window and the same times.
    expect(mic!.startSample).toBe(system!.startSample);
    expect(mic!.endSample).toBe(system!.endSample);
    expect(mic!.startedAt).toBe(system!.startedAt);
    expect(mic!.closedAt).toBe(system!.closedAt);
  });

  it("reports speaking channels while a segment is open and clears them when it closes", async () => {
    const h = harness();
    engine = h.engine;
    await engine.start({
      audioMode: "both",
      captureDisplayId: null,
      session: { sessionId: "s1", engineRunId: "run" },
    });

    for (let i = 0; i < 5; i += 1) h.taps["mic"]!(loud);
    await flushMicrotasks();
    expect(engine.getSnapshot().speakingChannels).toEqual(["mic"]);
    expect(h.state.captureStateReports.at(-1)?.speakingChannels).toEqual(["mic"]);

    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1)
      h.taps["mic"]!(quiet);
    await flushMicrotasks();
    expect(engine.getSnapshot().speakingChannels).toEqual([]);
  });

  it("markCutoff freezes the last received frame index; flush submits through it and keeps later audio open", async () => {
    const h = harness();
    engine = h.engine;
    await engine.start({
      audioMode: "both",
      captureDisplayId: null,
      session: { sessionId: "s1", engineRunId: "run" },
    });

    for (let i = 0; i < 10; i += 1) h.taps["mic"]!(loud);
    const cutoff = engine.markCutoff();
    expect(cutoff.lastFrameIndexByChannel).toEqual({ mic: 9, system: -1 });

    for (let i = 0; i < 5; i += 1) h.taps["mic"]!(loud); // after the cutoff
    const last = await engine.flush(cutoff);

    expect(last).toEqual({ mic: 0, system: null });
    const flushed = h.state.submittedSegments[0]!;
    expect(flushed.endReason).toBe("flush");
    expect(flushed.endSample).toBe(10 * 320);
    expect(engine.getSnapshot().speakingChannels).toEqual(["mic"]); // remainder still open
  });

  it("flush with nothing open resolves with nulls and submits nothing", async () => {
    const h = harness();
    engine = h.engine;
    await engine.start({
      audioMode: "both",
      captureDisplayId: null,
      session: { sessionId: "s1", engineRunId: "run" },
    });

    await expect(engine.flush(engine.markCutoff())).resolves.toEqual({ mic: null, system: null });
    expect(h.state.submittedSegments).toHaveLength(0);
  });

  it("without a session, frames are metered but never submitted", async () => {
    const h = harness();
    engine = h.engine;
    await engine.start({ audioMode: "both", captureDisplayId: null, session: null });

    for (let i = 0; i < 50; i += 1) h.taps["mic"]!(loud);
    for (let i = 0; i < 40; i += 1) h.taps["mic"]!(quiet);
    await flushMicrotasks();

    expect(h.state.submittedSegments).toHaveLength(0);
  });

  it("a single loud frame is not speech yet — the VAD's own onset confirmation decides", async () => {
    const h = harness();
    engine = h.engine;
    await engine.start(RUN);

    h.taps["mic"]!(loud);
    expect(engine.getSnapshot().speakingChannels).toEqual([]);

    h.taps["mic"]!(loud); // onset confirmed on the second consecutive frame
    expect(engine.getSnapshot().speakingChannels).toEqual(["mic"]);
  });

  it("a flush that consumes the whole open segment clears speakingChannels", async () => {
    const h = harness();
    engine = h.engine;
    await engine.start(RUN);

    for (let i = 0; i < 10; i += 1) h.taps["mic"]!(loud);
    expect(engine.getSnapshot().speakingChannels).toEqual(["mic"]);

    // No audio after the cutoff, so the flush leaves no remainder — the
    // production `cutoff: null` path always looks like this.
    await engine.flush(null);
    expect(engine.getSnapshot().speakingChannels).toEqual([]);
    expect(h.state.captureStateReports.at(-1)?.speakingChannels).toEqual([]);
  });

  it("flush waits for a submission still in flight instead of reporting nothing for that channel", async () => {
    const h = harness();
    const ack = deferred();
    window.api.transcription.submitSegment = async (segment) => {
      await ack.promise;
      h.state.submittedSegments = [...h.state.submittedSegments, segment];
      return { accepted: true };
    };
    engine = h.engine;
    await engine.start(RUN);

    // A segment closes on silence and is handed to main...
    for (let i = 0; i < 10; i += 1) h.taps["mic"]!(loud);
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1) {
      h.taps["mic"]!(quiet);
    }
    await flushMicrotasks();
    expect(h.state.submittedSegments).toHaveLength(0); // still mid-IPC

    // ...and the Ask lands while it is still unacknowledged. The VAD is idle,
    // so a flush that only consulted the VAD would answer "nothing here" for
    // audio main is about to receive.
    const flushing = engine.flush(engine.markCutoff());
    ack.resolve();

    await expect(flushing).resolves.toEqual({ mic: 0, system: null });
    expect(h.state.submittedSegments).toHaveLength(1);
  });

  it("keeps lastSubmitted monotonic when acknowledgements come back out of order", async () => {
    const h = harness();
    const gates: (() => void)[] = [];
    window.api.transcription.submitSegment = async (segment) => {
      await new Promise<void>((resolve) => gates.push(resolve));
      h.state.submittedSegments = [...h.state.submittedSegments, segment];
      return { accepted: true };
    };
    engine = h.engine;
    await engine.start(RUN);

    const utterance = (): void => {
      for (let i = 0; i < 5; i += 1) h.taps["mic"]!(loud);
      for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1) {
        h.taps["mic"]!(quiet);
      }
    };
    utterance();
    utterance();
    expect(gates).toHaveLength(2);

    // Sequence 1 is acknowledged first; the late ack for 0 must not walk the
    // high-water mark back and make main re-wait for audio it already has.
    gates[1]!();
    gates[0]!();

    await expect(engine.flush(engine.markCutoff())).resolves.toEqual({ mic: 1, system: null });
  });

  it("still answers a flush request when a submission is rejected", async () => {
    const h = harness();
    window.api.transcription.submitSegment = async () => {
      throw new Error("main refused the segment");
    };
    engine = h.engine;
    await engine.start(RUN);

    for (let i = 0; i < 10; i += 1) h.taps["mic"]!(loud);
    h.state.emitFlushRequest({
      requestId: "r1",
      sessionId: "s1",
      engineRunId: "run",
      cutoff: null,
    });
    await flushMicrotasks();

    // Main is blocked on `r1`: silence here would hang it until its own
    // timeout. The last *acknowledged* sequences are the honest answer.
    expect(h.state.flushCompletes).toHaveLength(1);
    expect(h.state.flushCompletes[0]).toMatchObject({
      requestId: "r1",
      lastSequenceByChannel: { mic: null, system: null },
    });
  });

  it("a start superseded by stop() releases what it acquired instead of committing", async () => {
    const requested = deferred();
    const release = deferred();
    let stoppedTracks = 0;
    const track = {
      stop: () => {
        stoppedTracks += 1;
      },
      kind: "audio",
    } as unknown as MediaStreamTrack;
    const stream = {
      getTracks: () => [track],
      getAudioTracks: () => [track],
      getVideoTracks: () => [],
      removeTrack: () => {},
    } as unknown as MediaStream;

    const h = harness({
      acquireMic: async () => {
        requested.resolve();
        await release.promise;
        return stream;
      },
    });
    engine = h.engine;

    const starting = engine.start(RUN);
    await requested.promise; // the device is open but not yet handed back
    engine.stop(); // the user switched capture off mid-acquisition
    release.resolve();

    await expect(starting).resolves.toBeUndefined();
    expect(stoppedTracks).toBe(1);
    expect(h.taps["mic"]).toBeUndefined();
    expect(engine.getSnapshot().isRunning).toBe(false);
    expect(engine.getSnapshot().isStarting).toBe(false);
  });

  it("recovers when the shared setup fails: no stranded isStarting, and Start still retries", async () => {
    let failWorklet = true;
    const h = harness({
      loadWorklet: async () => {
        if (!failWorklet) return;
        failWorklet = false;
        throw new Error("worklet module failed to load");
      },
    });
    engine = h.engine;
    const session = { sessionId: "s1", engineRunId: "run" };

    await engine.start({ audioMode: "both", captureDisplayId: null, session });

    const failed = engine.getSnapshot();
    expect(failed.isStarting).toBe(false);
    expect(failed.isRunning).toBe(false);
    expect(failed.errors).toEqual({
      mic: "worklet module failed to load",
      system: "worklet module failed to load",
    });
    // The half-built context is released, not leaked.
    expect(h.closed.contexts).toBe(1);

    // A stale `isStarting` would make every later attempt a silent no-op.
    await engine.start({ audioMode: "both", captureDisplayId: null, session });
    expect(engine.getSnapshot().isRunning).toBe(true);
    expect(engine.getSnapshot().errors).toEqual({ mic: null, system: null });
  });

  it("answers a flush request from main for its own run and ignores another run's", async () => {
    const h = harness();
    engine = h.engine;
    await engine.start({
      audioMode: "both",
      captureDisplayId: null,
      session: { sessionId: "s1", engineRunId: "run" },
    });

    h.state.emitFlushRequest({
      requestId: "r1",
      sessionId: "s1",
      engineRunId: "other",
      cutoff: null,
    });
    await flushMicrotasks();
    expect(h.state.flushCompletes).toHaveLength(0);

    h.state.emitFlushRequest({
      requestId: "r2",
      sessionId: "s1",
      engineRunId: "run",
      cutoff: null,
    });
    await flushMicrotasks();
    expect(h.state.flushCompletes[0]).toMatchObject({
      requestId: "r2",
      lastSequenceByChannel: { mic: null, system: null },
    });
  });

  // Replay mode is what `e2e/transcription-replay.spec.ts` drives the built
  // app with: main hands the renderer decoded fixture audio (env-gated,
  // `OVERLAY_REPLAY_WAV_*`) and the engine feeds it to the very same VAD and
  // submission path a live channel uses. The point pinned here is that the
  // *devices* are the only thing it replaces.
  it("replays fixture audio through the VAD and never opens a device", async () => {
    vi.useFakeTimers();
    try {
      const speechSeconds = 1;
      const silenceFrames = DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 5;
      const samples = new Float32Array(
        SEGMENT_SAMPLE_RATE * speechSeconds +
          (silenceFrames * SEGMENT_SAMPLE_RATE * DEFAULT_VAD_CONFIG.frameDurationMs) / 1000,
      );
      samples.fill(
        DEFAULT_VAD_CONFIG.onsetRmsThreshold * 2,
        0,
        SEGMENT_SAMPLE_RATE * speechSeconds,
      );

      let acquisitions = 0;
      const h = harness(
        {
          acquireMic: async () => {
            acquisitions += 1;
            return fakeStream();
          },
          acquireSystem: async () => {
            acquisitions += 1;
            return fakeStream();
          },
        },
        [{ channel: "system", sampleRate: SEGMENT_SAMPLE_RATE, pcm16: floatTo16BitPcm(samples) }],
      );
      engine = h.engine;

      await engine.start(RUN);
      expect(engine.getSnapshot().isRunning).toBe(true);

      // Paced at the real frame duration, exactly as a live tap delivers.
      await vi.advanceTimersByTimeAsync(
        (samples.length / SEGMENT_SAMPLE_RATE) * 1000 + DEFAULT_VAD_CONFIG.frameDurationMs,
      );

      expect(h.state.submittedSegments).toHaveLength(1);
      expect(h.state.submittedSegments[0]).toMatchObject({
        sessionId: "s1",
        engineRunId: "run",
        channel: "system",
        sequence: 0,
        sampleRate: SEGMENT_SAMPLE_RATE,
        endReason: "silence",
      });
      expect(acquisitions).toBe(0);
      expect(engine.getSnapshot().speakingChannels).toEqual([]);

      // A replayed run is a committed run like any other: main blocks an Ask
      // on this reply and cannot tell which kind of run is answering.
      h.state.emitFlushRequest({
        requestId: "r1",
        sessionId: "s1",
        engineRunId: "run",
        cutoff: null,
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(h.state.flushCompletes[0]).toMatchObject({
        requestId: "r1",
        lastSequenceByChannel: { mic: null, system: 0 },
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
