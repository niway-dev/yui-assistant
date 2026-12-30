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

/**
 * `currentTime` is a real context's own monotonic clock, running from its
 * creation — here driven by the fake wall clock, so `now() - currentTime *
 * 1000` is the stable epoch the engine anchors channels on, exactly as in a
 * browser.
 */
function fakeAudioContext(onClose: () => void, elapsedMs: () => number): AudioContext {
  return {
    sampleRate: 16000,
    get currentTime() {
      return elapsedMs() / 1000;
    },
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
 *
 * A delivered frame covers `[t, t + 20 ms)` of the audio context's clock and
 * is handed over once it is complete — so the callback runs at the end of the
 * instant it carries, and carries that instant's *start* as its context time,
 * which is what the real worklet posts alongside the samples.
 */
function harness(
  overrides: Partial<CaptureEngineDeps> = {},
  replayFixtures?: ReplayFixture[],
  /** Which channel the n-th tap belongs to; default mic first, then system. */
  channelForTap: (n: number) => "mic" | "system" = (n) => (n === 0 ? "mic" : "system"),
) {
  const state = installFakeApi({
    currentSession: { sessionId: "s1", profileSlug: "interview" },
    ...(replayFixtures ? { replayFixtures } : {}),
  });
  const taps: Record<string, (frame: Float32Array) => void> = {};
  /** The raw callbacks, so `tick` can hand both channels a frame at the same instant. */
  const rawTaps: Record<string, (frame: Float32Array, contextTime?: number) => void> = {};
  const closed = { contexts: 0 };
  let tapCount = 0;
  let nowMs = 100_000;
  /** Set when the run creates its context; the context clock counts from here. */
  let contextCreatedAtMs = nowMs;
  const contextTimeSec = (): number => (nowMs - contextCreatedAtMs) / 1000;
  /** One 20 ms instant on the audio clock, handed to whichever taps are listening. */
  const deliver = (frames: Partial<Record<"mic" | "system", Float32Array>>): void => {
    const contextTime = contextTimeSec();
    nowMs += DEFAULT_VAD_CONFIG.frameDurationMs;
    if (frames.mic) rawTaps["mic"]?.(frames.mic, contextTime);
    if (frames.system) rawTaps["system"]?.(frames.system, contextTime);
  };
  const engine = createCaptureEngine({
    api: window.api,
    createAudioContext: () => {
      contextCreatedAtMs = nowMs;
      return fakeAudioContext(
        () => {
          closed.contexts += 1;
        },
        () => nowMs - contextCreatedAtMs,
      );
    },
    loadWorklet: async () => {},
    createTap: (_ctx, _stream, onFrame) => {
      const channel = channelForTap(tapCount);
      rawTaps[channel] = onFrame;
      taps[channel] = (frame) => deliver(channel === "mic" ? { mic: frame } : { system: frame });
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
    /** The fake wall clock, for a test that needs the instant a frame belongs to. */
    now: () => nowMs,
    /**
     * One 20 ms instant of wall clock, delivered to both channels at once —
     * the only way to express "the same acoustic moment reached both taps",
     * which per-channel `taps[...]` calls cannot (each one advances the clock).
     */
    tick: (mic: Float32Array | null, system: Float32Array | null) => {
      deliver({ ...(mic ? { mic } : {}), ...(system ? { system } : {}) });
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
   * The property that matters is "the same acoustic instant gets the same wall
   * time on both channels" — not "the same frame index does", which is a
   * different and weaker claim. Each channel's frame 0 happens at its own wall
   * time: the microphone tap starts delivering as soon as its source is
   * connected, while the system tap only starts after `getScreenSource` and
   * `getDisplayMedia` have resolved. Anchoring both channels on one origin
   * read in `start()` therefore stamps the same instant differently by exactly
   * the system-acquisition time, and stamps both early in absolute terms by
   * the whole acquisition path — which is what silently disabled D23's
   * backward-only echo window in Phase 11's manual session (a microphone turn
   * stamped 727 ms *before* the identical system turn), and what let speech
   * spoken after an Ask past the epoch filter in `ask-session.ts`.
   *
   * The anchor is the shared `AudioContext` instead: one epoch for the
   * context's `currentTime === 0`, plus the context time each rig's own first
   * frame carries.
   */
  it("stamps the same acoustic instant with the same wall time on both channels, however far apart their taps started", async () => {
    // 700 ms of system acquisition, expressed as what the microphone tap is
    // doing meanwhile: 35 frames of room tone that the system channel will
    // never have. Its frame 0 is the microphone's frame 35.
    const framesBeforeSystem = 35;
    let feedMicOnly = (): void => {};
    const h = harness({
      acquireSystem: async () => {
        feedMicOnly();
        return fakeStream();
      },
    });
    feedMicOnly = () => {
      for (let i = 0; i < framesBeforeSystem; i += 1) h.tick(quiet, null);
    };
    engine = h.engine;
    await engine.start(RUN);

    // One acoustic timeline from here on: every tick is one 20 ms instant that
    // reaches both taps. It opens with shared room tone so both channels have
    // a full pre-roll behind the onset — otherwise the younger channel's
    // segment is clamped at its own frame 0 and the two cover different audio,
    // which says nothing about their clocks.
    for (let i = 0; i < 20; i += 1) h.tick(quiet, quiet);
    const speechBeganAtMs = h.now();
    for (let i = 0; i < 50; i += 1) h.tick(loud, loud);
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1)
      h.tick(quiet, quiet);
    await flushMicrotasks();

    const mic = h.state.submittedSegments.find((s) => s.channel === "mic");
    const system = h.state.submittedSegments.find((s) => s.channel === "system");
    expect(mic).toBeDefined();
    expect(system).toBeDefined();
    // The same audio at different frame indices — this is precisely what the
    // "same frame index" property could not express.
    expect(mic!.startSample - system!.startSample).toBe(framesBeforeSystem * 320);
    expect(mic!.startedAt).toBe(system!.startedAt);
    expect(mic!.closedAt).toBe(system!.closedAt);

    // And absolute, not merely consistent: the stamps have to be comparable
    // with the `Date.now()` the Ask cutoff and the `screen`/`ask` events use.
    // The segment opens one pre-roll before the speech the VAD confirmed.
    for (const segment of [mic!, system!]) {
      expect(segment.startedAt).toBeLessThanOrEqual(speechBeganAtMs);
      expect(segment.startedAt).toBeGreaterThanOrEqual(
        speechBeganAtMs - DEFAULT_VAD_CONFIG.preRollMs - DEFAULT_VAD_CONFIG.frameDurationMs,
      );
    }
  });

  /**
   * The context time rides on the message from the worklet; if it ever fails
   * to (an older worklet bundle left behind by a stale build, a tap under
   * test), the origin falls back to the context clock read on receipt — late
   * by the trip through the port, but still on the same clock and still
   * absolute, rather than NaN.
   */
  it("anchors on the context clock read on receipt when a frame carries no context time", async () => {
    let untimedTap = (_frame: Float32Array): void => {};
    const h = harness({
      createTap: (_ctx, _stream, onFrame) => {
        untimedTap = (frame) => onFrame(frame);
        return { disconnect: () => {} };
      },
    });
    engine = h.engine;
    await engine.start({ audioMode: "microphone", captureDisplayId: null, session: SESSION });

    // This tap never moves the clock, so the context time read on receipt is
    // the instant the first frame arrived — the origin the segment's own
    // sample positions are then counted from.
    const firstFrameAtMs = h.now();
    for (let i = 0; i < 20; i += 1) untimedTap(loud);
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1) {
      untimedTap(quiet);
    }
    await flushMicrotasks();

    const segment = h.state.submittedSegments[0]!;
    expect(segment.startedAt).toBe(firstFrameAtMs + Math.round(segment.startSample / 16));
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

  /**
   * `stop()` cleared its own copy and never told main, so after Pause the
   * Thread line kept "speech in progress" for a session nobody was capturing.
   */
  it("stop() tells main nothing is being spoken any more", async () => {
    const h = harness();
    engine = h.engine;
    await engine.start(RUN);
    for (let i = 0; i < 5; i += 1) h.taps["mic"]!(loud);
    expect(h.state.captureStateReports.at(-1)?.speakingChannels).toEqual(["mic"]);

    engine.stop();
    await flushMicrotasks();

    expect(h.state.captureStateReports.at(-1)).toMatchObject({
      sessionId: "s1",
      engineRunId: "run",
      speakingChannels: [],
    });
  });

  describe("capture report for transcription health (ADR-0035)", () => {
    it("reports each channel's health and that capture is running", async () => {
      const h = harness();
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      expect(h.state.captureStateReports.at(-1)).toMatchObject({
        running: true,
        channels: { mic: "live", system: "off" },
      });
    });

    it("reports a refused channel as denied and a failed one as lost", async () => {
      const h = harness({
        acquireMic: async () => {
          throw Object.assign(new Error("Permission denied"), { name: "NotAllowedError" });
        },
        acquireSystem: async () => {
          throw new Error("no source");
        },
      });
      engine = h.engine;
      await engine.start(RUN);
      expect(h.state.captureStateReports.at(-1)).toMatchObject({
        running: false,
        channels: { mic: "denied", system: "lost" },
      });
    });

    it("keeps reporting at least once a heartbeat while running, so silence from it means something", async () => {
      const h = harness({ heartbeatMs: 10 });
      engine = h.engine;
      await engine.start(RUN);
      const before = h.state.captureStateReports.length;
      await vi.waitFor(
        () => expect(h.state.captureStateReports.length - before).toBeGreaterThanOrEqual(2),
        { interval: 5 },
      );
      await engine.stop();
      const after = h.state.captureStateReports.length;
      await new Promise((r) => setTimeout(r, 30));
      expect(h.state.captureStateReports.length).toBe(after);
    });

    it("reports running: false on stop", async () => {
      const h = harness();
      engine = h.engine;
      await engine.start(RUN);
      await engine.stop();
      expect(h.state.captureStateReports.at(-1)).toMatchObject({ running: false });
    });
  });

  /**
   * Pause used to tear the rigs down with the open segment still in the VAD:
   * up to 12 s of the last thing said, never submitted (spec P8).
   */
  it("stop({ flush: true }) submits the open segment before teardown and waits for its ack", async () => {
    const h = harness();
    engine = h.engine;
    const ack = deferred();
    const submit = window.api.transcription.submitSegment;
    window.api.transcription.submitSegment = async (segment) => {
      await ack.promise;
      return submit(segment);
    };
    await engine.start(RUN);
    for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);

    let done = false;
    const stopping = engine.stop({ flush: true }).then(() => {
      done = true;
    });
    // Torn down at once — no more frames, no live device — but not resolved
    // until main acknowledged what the flush submitted.
    expect(engine.getSnapshot().isRunning).toBe(false);
    expect(h.taps["mic"]).toBeUndefined();
    await flushMicrotasks();
    expect(done).toBe(false);

    ack.resolve();
    await stopping;
    expect(h.state.submittedSegments).toHaveLength(1);
    expect(h.state.submittedSegments[0]).toMatchObject({
      channel: "mic",
      sessionId: "s1",
      engineRunId: "run",
      endReason: "flush",
    });
  });

  it("stop() without flush still discards the open segment (the quit and restart paths)", async () => {
    const h = harness();
    engine = h.engine;
    await engine.start(RUN);
    for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);
    await engine.stop();
    expect(h.state.submittedSegments).toHaveLength(0);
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

  /**
   * Replay has no `AudioContext` to anchor on, and needs none: both replay
   * rigs are built and paced together in `startReplay`, so their frame 0 is
   * the same instant and one origin for the run is exactly right there.
   */
  it("replays both channels from one origin, so one fixture instant is stamped the same on each", async () => {
    vi.useFakeTimers();
    try {
      const silenceFrames = DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 5;
      const samples = new Float32Array(
        SEGMENT_SAMPLE_RATE +
          (silenceFrames * SEGMENT_SAMPLE_RATE * DEFAULT_VAD_CONFIG.frameDurationMs) / 1000,
      );
      samples.fill(DEFAULT_VAD_CONFIG.onsetRmsThreshold * 2, 0, SEGMENT_SAMPLE_RATE);
      const pcm16 = floatTo16BitPcm(samples);

      const h = harness({}, [
        { channel: "mic", sampleRate: SEGMENT_SAMPLE_RATE, pcm16 },
        { channel: "system", sampleRate: SEGMENT_SAMPLE_RATE, pcm16 },
      ]);
      engine = h.engine;

      await engine.start(RUN);
      await vi.advanceTimersByTimeAsync(
        (samples.length / SEGMENT_SAMPLE_RATE) * 1000 + DEFAULT_VAD_CONFIG.frameDurationMs,
      );

      const mic = h.state.submittedSegments.find((s) => s.channel === "mic");
      const system = h.state.submittedSegments.find((s) => s.channel === "system");
      expect(mic).toBeDefined();
      expect(system).toBeDefined();
      expect(mic!.startSample).toBe(system!.startSample);
      expect(mic!.startedAt).toBe(system!.startedAt);
      expect(mic!.closedAt).toBe(system!.closedAt);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("captureEngine — input liveness (spec 2026-10-13 §4.3)", () => {
  let engine: CaptureEngine;
  afterEach(() => engine?.stop());

  /** A track that can end, mute and unmute, with the device it reads. */
  function fakeTrack(deviceId: string, extra: { groupId?: string; label?: string } = {}) {
    const listeners: Record<string, Set<() => void>> = {};
    return {
      deviceId,
      label: extra.label ?? "",
      stopped: false,
      getSettings: () => ({ deviceId, ...(extra.groupId ? { groupId: extra.groupId } : {}) }),
      addEventListener: (type: string, fn: () => void) => {
        (listeners[type] ??= new Set()).add(fn);
      },
      removeEventListener: (type: string, fn: () => void) => listeners[type]?.delete(fn),
      stop() {
        this.stopped = true;
      },
      fire: (type: string) => {
        for (const fn of listeners[type] ?? []) fn();
      },
    };
  }
  function streamOf(track: ReturnType<typeof fakeTrack>): MediaStream {
    return {
      getTracks: () => [track],
      getAudioTracks: () => [track],
      getVideoTracks: () => [],
      removeTrack: () => {},
    } as unknown as MediaStream;
  }

  const FAST = {
    watchdogIntervalMs: 5,
    frameStallMs: 30,
    mutedSilentMs: 10,
    digitalSilenceMs: 200,
    resumeTimeoutMs: 20,
    reacquireBackoffMs: [5, 10, 20],
  };

  function livenessHarness(over: Partial<CaptureEngineDeps> = {}) {
    const micTracks: Array<ReturnType<typeof fakeTrack>> = [];
    const micRequests: Array<string | null> = [];
    let micAvailable = true;
    let inputs = ["usb-mic", "built-in"];
    let deviceListener: (() => void) | null = null;
    const contexts: Array<{ state: string; onstatechange: (() => void) | null; resumes: number }> =
      [];
    const h = harness(
      {
        liveness: FAST,
        acquireMic: async (deviceId) => {
          micRequests.push(deviceId);
          if (!micAvailable) throw new Error("Requested device not found");
          const track = fakeTrack(deviceId ?? "usb-mic");
          micTracks.push(track);
          return streamOf(track);
        },
        // The concrete inputs the OS lists — the same set the picker shows.
        listAudioInputs: async () =>
          inputs.map((id) => ({ deviceId: id, label: id, groupId: `group-${id}` })),
        onDeviceChange: (listener) => {
          deviceListener = listener;
          return () => {
            deviceListener = null;
          };
        },
        ...over,
      },
      undefined,
      // Every liveness test captures the microphone alone, across rebuilds.
      () => "mic",
    );
    return {
      ...h,
      micTracks,
      micRequests,
      contexts,
      setMicAvailable: (value: boolean) => {
        micAvailable = value;
      },
      setInputs: (next: string[]) => {
        inputs = next;
      },
      fireDeviceChange: () => deviceListener?.(),
    };
  }

  it("on `ended`, keeps the open speech, marks the channel lost, and re-acquires the same device", async () => {
    const h = livenessHarness();
    engine = h.engine;
    await engine.start({ ...RUN, audioMode: "microphone" });
    for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);

    h.micTracks[0]!.fire("ended");

    expect(h.state.submittedSegments.at(-1)).toMatchObject({ channel: "mic", endReason: "flush" });
    expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("lost");
    await vi.waitFor(() => expect(h.micRequests).toHaveLength(2), { interval: 2 });
    expect(h.micRequests[1]).toBe("usb-mic");
    await vi.waitFor(() => expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live"), {
      interval: 2,
    });
  });

  it("keeps trying the pinned microphone with backoff, and never falls back to the default", async () => {
    const h = livenessHarness();
    engine = h.engine;
    await engine.start({ ...RUN, audioMode: "microphone" });
    h.setMicAvailable(false);
    h.micTracks[0]!.fire("ended");

    await vi.waitFor(() => expect(h.micRequests.length).toBeGreaterThanOrEqual(4), {
      interval: 2,
    });
    expect(new Set(h.micRequests.slice(1))).toEqual(new Set(["usb-mic"]));
    expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("lost");
  });

  it("treats the pinned microphone vanishing from the device list as lost, and picks it up when it returns", async () => {
    const h = livenessHarness();
    engine = h.engine;
    await engine.start({ ...RUN, audioMode: "microphone" });
    h.setMicAvailable(false);
    h.setInputs(["built-in"]);
    h.fireDeviceChange();
    await vi.waitFor(() => expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("lost"), {
      interval: 2,
    });

    h.setMicAvailable(true);
    h.setInputs(["usb-mic", "built-in"]);
    h.fireDeviceChange();
    await vi.waitFor(() => expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live"), {
      interval: 2,
    });
    expect(h.micRequests.at(-1)).toBe("usb-mic");
  });

  it("reads a track muted for longer than the threshold as silent", async () => {
    const h = livenessHarness();
    engine = h.engine;
    await engine.start({ ...RUN, audioMode: "microphone" });
    h.micTracks[0]!.fire("mute");
    await vi.waitFor(
      () => expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("silent"),
      { interval: 2 },
    );
    h.micTracks[0]!.fire("unmute");
    expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live");
  });

  it("reads exact-zero microphone frames for the threshold as silent, and quiet noise as live", async () => {
    const h = livenessHarness();
    engine = h.engine;
    await engine.start({ ...RUN, audioMode: "microphone" });
    // 20 ms of fake clock per frame: 200 ms of exact zeros is 11 frames.
    for (let i = 0; i < 11; i += 1) h.taps["mic"]!(new Float32Array(320));
    expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("silent");
    h.taps["mic"]!(new Float32Array(320).fill(0.0001));
    expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live");
  });

  it("the watchdog notices frames stopping, keeps the open speech and rebuilds the run when they do not resume", async () => {
    let wall = 0;
    const h = livenessHarness({ now: () => wall });
    engine = h.engine;
    await engine.start({ ...RUN, audioMode: "microphone" });
    for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);

    wall += 1_000; // no frame for a second: far past the 30 ms stall threshold
    await vi.waitFor(
      () => expect(h.state.submittedSegments.at(-1)).toMatchObject({ endReason: "flush" }),
      { interval: 2 },
    );
    await vi.waitFor(() => expect(h.micRequests).toHaveLength(2), { interval: 2 });
    expect(h.micRequests[1]).toBe("usb-mic");
    expect(h.closed.contexts).toBeGreaterThanOrEqual(1);
  });

  it("asks a suspended context to resume, and flushes what was open", async () => {
    const resumed: string[] = [];
    let ctx: { state: string; onstatechange: (() => void) | null } | null = null;
    const h = livenessHarness({
      createAudioContext: () => {
        const c = {
          state: "running",
          onstatechange: null as (() => void) | null,
          sampleRate: 16000,
          currentTime: 0,
          close: async () => {},
          resume: async () => {
            resumed.push("resume");
            c.state = "running";
          },
          createAnalyser: () => ({
            fftSize: 1024,
            getFloatTimeDomainData: (a: Float32Array) => a.fill(0.2),
            disconnect: () => {},
          }),
          createMediaStreamSource: () => ({ connect: () => {} }),
        };
        ctx = c;
        return c as unknown as AudioContext;
      },
    });
    engine = h.engine;
    await engine.start({ ...RUN, audioMode: "microphone" });
    for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);

    ctx!.state = "suspended";
    ctx!.onstatechange?.();

    expect(h.state.submittedSegments.at(-1)).toMatchObject({ endReason: "flush" });
    expect(resumed).toEqual(["resume"]);
  });

  it("flushes on sleep and rebuilds the run on wake, continuing its sequences", async () => {
    const h = livenessHarness();
    engine = h.engine;
    await engine.start({ ...RUN, audioMode: "microphone" });
    for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);

    h.state.emitPowerEvent("suspend");
    expect(h.state.submittedSegments).toHaveLength(1);
    expect(h.state.submittedSegments[0]!.sequence).toBe(0);

    h.state.emitPowerEvent("resume");
    await vi.waitFor(() => expect(h.micRequests).toHaveLength(2), { interval: 2 });
    await vi.waitFor(() => expect(engine.getSnapshot().isRunning).toBe(true), { interval: 2 });
    for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);
    await engine.flush(null);
    expect(h.state.submittedSegments.at(-1)!.sequence).toBe(1);
  });

  /**
   * Main refuses a sequence it has already seen as a duplicate. A Resume used
   * to start the rigs again at 0 for the same engine run, so everything said
   * after it was silently dropped until the count passed the old one.
   */
  it("continues sequences across Pause and Resume within the same engine run", async () => {
    const h = livenessHarness();
    engine = h.engine;
    await engine.start({ ...RUN, audioMode: "microphone" });
    for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);
    await engine.stop({ flush: true });
    expect(h.state.submittedSegments.at(-1)!.sequence).toBe(0);

    await engine.start({ ...RUN, audioMode: "microphone" });
    for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);
    await engine.stop({ flush: true });
    expect(h.state.submittedSegments.at(-1)!.sequence).toBe(1);
    // …and stays on the microphone it started with, not whatever the default is now.
    expect(h.micRequests).toEqual([null, "usb-mic"]);
  });

  describe("holes in the audio become transcript gaps (ADR-0037)", () => {
    it("reports a lost input's span, from its last frame to the first frame after re-acquisition", async () => {
      let wall = 1_000_000;
      const h = livenessHarness({ now: () => wall });
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      h.taps["mic"]!(quiet);
      const lastFrame = wall;

      h.micTracks[0]!.fire("ended");
      wall += 8_000;
      await vi.waitFor(
        () => expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live"),
        { interval: 2 },
      );
      h.taps["mic"]!(quiet);

      const gaps = h.state.captureStateReports.flatMap((r) => r.gaps ?? []);
      expect(gaps).toEqual([
        { channel: "mic", startMs: lastFrame, endMs: wall, reason: "input-lost" },
      ]);
    });

    it("reports frames that stopped and came back as a stalled context", async () => {
      let wall = 1_000_000;
      const h = livenessHarness({ now: () => wall, liveness: { ...FAST, frameStallMs: 5_000 } });
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      h.taps["mic"]!(quiet);
      const lastFrame = wall;
      wall += 6_000;
      h.taps["mic"]!(quiet);

      const gaps = h.state.captureStateReports.flatMap((r) => r.gaps ?? []);
      expect(gaps).toEqual([
        { channel: "mic", startMs: lastFrame, endMs: wall, reason: "context-stalled" },
      ]);
    });

    it("reports nothing for an ordinary run of frames", async () => {
      const h = livenessHarness();
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      for (let i = 0; i < 50; i += 1) h.taps["mic"]!(quiet);
      expect(h.state.captureStateReports.flatMap((r) => r.gaps ?? [])).toEqual([]);
    });
  });

  describe("muting the microphone (the rail's Mute button)", () => {
    /** The last report's microphone health and the track's enabled flag, which a disabled track reads as `false`. */
    const trackEnabled = (track: ReturnType<typeof fakeTrack>): boolean | undefined =>
      (track as unknown as { enabled?: boolean }).enabled;

    it("flushes what was being said, disables the track, reports muted, and transcribes nothing until unmuted", async () => {
      const h = livenessHarness();
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);

      engine.setMicMuted(true);

      expect(engine.getSnapshot().micMuted).toBe(true);
      expect(h.state.submittedSegments.at(-1)).toMatchObject({
        channel: "mic",
        endReason: "flush",
      });
      expect(trackEnabled(h.micTracks[0]!)).toBe(false);
      expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("muted");
      expect(engine.getSnapshot().captureState.mic).toBe("active");

      // Speech while muted — if the track ever leaked audio — is never segmented.
      const before = h.state.submittedSegments.length;
      for (let i = 0; i < 60; i += 1) h.taps["mic"]!(loud);
      await engine.flush(null);
      expect(h.state.submittedSegments).toHaveLength(before);
      expect(engine.getSnapshot().speakingChannels).toEqual([]);

      const unmutedAt = h.now();
      engine.setMicMuted(false);
      expect(trackEnabled(h.micTracks[0]!)).toBe(true);
      expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live");
      for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);
      await engine.flush(null);
      const after = h.state.submittedSegments.at(-1)!;
      expect(after.sequence).toBe(1);
      // Stamped when it was said (less the VAD's own pre-roll of silent frames),
      // not as if it followed the pre-mute audio directly.
      expect(after.startedAt).toBeGreaterThanOrEqual(unmutedAt - DEFAULT_VAD_CONFIG.preRollMs);
    });

    it("never reads the silence of a mute as a dead microphone", async () => {
      const h = livenessHarness();
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      engine.setMicMuted(true);
      // Well past `digitalSilenceMs` of exact zeros, which a live microphone would read as silent.
      for (let i = 0; i < 30; i += 1) h.taps["mic"]!(new Float32Array(320));
      engine.setMicMuted(false);
      expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live");
    });

    it("a microphone switched to, or re-acquired, while muted comes up muted", async () => {
      const h = livenessHarness();
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      engine.setMicMuted(true);

      await expect(engine.switchMic("built-in")).resolves.toBe(true);
      expect(trackEnabled(h.micTracks.at(-1)!)).toBe(false);
      expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("muted");

      h.micTracks.at(-1)!.fire("ended");
      await vi.waitFor(() => expect(h.micTracks).toHaveLength(3), { interval: 2 });
      expect(trackEnabled(h.micTracks.at(-1)!)).toBe(false);
    });

    it("outlives Pause and Resume, and is a no-op while already in that state", async () => {
      const h = livenessHarness();
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      engine.setMicMuted(true);
      const reports = h.state.captureStateReports.length;
      engine.setMicMuted(true);
      expect(h.state.captureStateReports).toHaveLength(reports);

      await engine.stop({ flush: true });
      expect(engine.getSnapshot().micMuted).toBe(true);
      await engine.start({ ...RUN, audioMode: "microphone" });
      expect(trackEnabled(h.micTracks.at(-1)!)).toBe(false);
      expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("muted");
    });

    it("the meter reads 0 while muted", async () => {
      vi.useFakeTimers();
      try {
        const h = livenessHarness();
        engine = h.engine;
        await engine.start({ ...RUN, audioMode: "microphone" });
        await vi.advanceTimersByTimeAsync(100);
        expect(engine.getSnapshot().micLevel).toBeGreaterThan(0);
        engine.setMicMuted(true);
        await vi.advanceTimersByTimeAsync(100);
        expect(engine.getSnapshot().micLevel).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("switching sources mid-session (owner decision 2026-10-13)", () => {
    it("moves the microphone to the chosen device, keeping what was being said and the sequence count", async () => {
      const h = livenessHarness();
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);

      await expect(engine.switchMic("built-in")).resolves.toBe(true);

      expect(h.state.submittedSegments.at(-1)).toMatchObject({ sequence: 0, endReason: "flush" });
      expect(h.micRequests.at(-1)).toBe("built-in");
      expect(h.micTracks[0]!.stopped).toBe(true);
      expect(engine.getSnapshot().micDeviceId).toBe("built-in");
      for (let i = 0; i < 30; i += 1) h.taps["mic"]!(loud);
      await engine.flush(null);
      expect(h.state.submittedSegments.at(-1)!.sequence).toBe(1);

      // From now on, a lost input comes back on the device that was chosen.
      h.micTracks.at(-1)!.fire("ended");
      await vi.waitFor(() => expect(h.micRequests.at(-1)).toBe("built-in"), { interval: 2 });
    });

    it("keeps the current microphone when the chosen one cannot be opened", async () => {
      const h = livenessHarness();
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      h.setMicAvailable(false);

      await expect(engine.switchMic("broken")).resolves.toBe(false);

      expect(h.micTracks[0]!.stopped).toBe(false);
      expect(engine.getSnapshot().micDeviceId).toBe("usb-mic");
      expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live");
    });

    it("moves system audio to the chosen display", async () => {
      const requested: Array<string | null | undefined> = [];
      const h = harness();
      window.api.capture.getScreenSource = async (displayId) => {
        requested.push(displayId);
        return { id: `screen:${displayId}`, name: "Screen", displayId: displayId ?? "1" };
      };
      engine = h.engine;
      await engine.start(RUN);

      await expect(engine.switchDisplay("2")).resolves.toBe(true);

      expect(requested.at(-1)).toBe("2");
      expect(engine.getSnapshot().captureDisplayId).toBe("2");
      expect(h.state.captureStateReports.at(-1)?.channels?.system).toBe("live");
    });

    it("tells main the picked display so screenshots follow it, running or not", async () => {
      const told: Array<string | null> = [];
      const h = harness();
      window.api.capture.setSessionDisplay = async (displayId) => {
        told.push(displayId);
      };
      engine = h.engine;

      await engine.switchDisplay("3");
      await engine.start(RUN);
      await engine.switchDisplay("2");
      await engine.switchDisplay(null);

      expect(told).toEqual(["3", "2", null]);
    });

    it("applies a choice made while capture is stopped to the next start", async () => {
      const h = livenessHarness();
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      await engine.stop();
      await engine.switchMic("built-in");
      await engine.start({ ...RUN, audioMode: "microphone" });
      expect(h.micRequests.at(-1)).toBe("built-in");
    });
  });

  describe("a lost input that never comes back still becomes a gap (review finding 1)", () => {
    it("Pause with the microphone still lost reports the hole from its last frame to the stop", async () => {
      let wall = 1_000_000;
      const h = livenessHarness({ now: () => wall });
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      h.taps["mic"]!(quiet);
      const lastFrame = wall;

      h.setMicAvailable(false);
      h.micTracks[0]!.fire("ended");
      await vi.waitFor(() => expect(h.micRequests.length).toBeGreaterThanOrEqual(2), {
        interval: 2,
      });
      wall += 5_000;
      await engine.stop({ flush: true });

      const gaps = h.state.captureStateReports.flatMap((r) => r.gaps ?? []);
      expect(gaps).toEqual([
        { channel: "mic", startMs: lastFrame, endMs: wall, reason: "input-lost" },
      ]);
    });

    it("a replacement rig stopped before its first frame still reports the hole it was opened for", async () => {
      let wall = 1_000_000;
      const h = livenessHarness({ now: () => wall });
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      h.taps["mic"]!(quiet);
      const lastFrame = wall;

      h.micTracks[0]!.fire("ended");
      await vi.waitFor(() => expect(h.micTracks).toHaveLength(2), { interval: 2 });
      await vi.waitFor(
        () => expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live"),
        { interval: 2 },
      );
      wall += 3_000;
      await engine.stop({ flush: true });

      const gaps = h.state.captureStateReports.flatMap((r) => r.gaps ?? []);
      expect(gaps).toEqual([
        { channel: "mic", startMs: lastFrame, endMs: wall, reason: "input-lost" },
      ]);
    });
  });

  describe("a rebuild that cannot reach an input keeps retrying it (review finding 2)", () => {
    it("(A) every channel fails after wake: capture stays running and retries the pinned device with backoff", async () => {
      let wall = 1_000_000;
      const h = livenessHarness({ now: () => wall });
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      h.taps["mic"]!(quiet);
      const lastFrame = wall;

      h.setMicAvailable(false);
      h.state.emitPowerEvent("resume");
      await vi.waitFor(() => expect(h.micRequests.length).toBeGreaterThanOrEqual(4), {
        interval: 2,
      });
      expect(new Set(h.micRequests.slice(1))).toEqual(new Set(["usb-mic"]));
      expect(engine.getSnapshot().isRunning).toBe(true);
      expect(h.state.captureStateReports.at(-1)).toMatchObject({
        running: true,
        channels: { mic: "lost" },
      });

      h.setMicAvailable(true);
      await vi.waitFor(
        () => expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live"),
        { interval: 2 },
      );
      expect(engine.getSnapshot().errors.mic).toBeNull();
      wall += 4_000;
      h.taps["mic"]!(quiet);
      const gaps = h.state.captureStateReports.flatMap((r) => r.gaps ?? []);
      expect(gaps).toEqual([
        { channel: "mic", startMs: lastFrame, endMs: wall, reason: "input-lost" },
      ]);
    });

    it("(B) the microphone fails after wake while system audio comes back: the microphone is retried", async () => {
      // Tap order: mic, system (first run); system (rebuild); mic (recovery).
      const tapChannels: Array<"mic" | "system"> = ["mic", "system", "system", "mic"];
      let micAvailable = true;
      const micRequests: Array<string | null> = [];
      const h = harness(
        {
          liveness: FAST,
          acquireMic: async (deviceId) => {
            micRequests.push(deviceId);
            if (!micAvailable) throw new Error("Requested device not found");
            return streamOf(fakeTrack(deviceId ?? "usb-mic"));
          },
          listAudioInputs: async () => [
            { deviceId: "usb-mic", label: "USB Microphone", groupId: "g-usb" },
          ],
          onDeviceChange: () => () => {},
        },
        undefined,
        (n) => tapChannels[n] ?? "mic",
      );
      engine = h.engine;
      await engine.start(RUN);

      micAvailable = false;
      h.state.emitPowerEvent("resume");
      await vi.waitFor(() => expect(micRequests.length).toBeGreaterThanOrEqual(3), {
        interval: 2,
      });
      expect(new Set(micRequests.slice(1))).toEqual(new Set(["usb-mic"]));
      expect(h.state.captureStateReports.at(-1)).toMatchObject({
        running: true,
        channels: { mic: "lost", system: "live" },
      });

      micAvailable = true;
      await vi.waitFor(
        () => expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live"),
        { interval: 2 },
      );
    });

    it("a first Start that reaches no input still stays stopped (Start is the retry)", async () => {
      const h = livenessHarness();
      h.setMicAvailable(false);
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      expect(engine.getSnapshot().isRunning).toBe(false);
      await new Promise((r) => setTimeout(r, 30));
      expect(h.micRequests).toHaveLength(1);
    });
  });

  describe("the microphone is never pinned to a Chromium alias (review finding 4)", () => {
    function aliasHarness(
      track: ReturnType<typeof fakeTrack>,
      inputs: Array<{ deviceId: string; label: string; groupId: string }>,
    ) {
      const micRequests: Array<string | null> = [];
      let first = true;
      const h = harness(
        {
          liveness: FAST,
          acquireMic: async (deviceId) => {
            micRequests.push(deviceId);
            if (first) {
              first = false;
              return streamOf(track);
            }
            return streamOf(fakeTrack(deviceId ?? "default"));
          },
          listAudioInputs: async () => inputs,
          onDeviceChange: () => () => {},
        },
        undefined,
        () => "mic",
      );
      return { ...h, micRequests };
    }
    const INPUTS = [
      { deviceId: "usb-mic", label: "USB Microphone", groupId: "g-usb" },
      { deviceId: "built-in", label: "MacBook Pro Microphone", groupId: "g-built-in" },
    ];

    it("resolves the default alias to the real device by groupId, and re-acquires that device", async () => {
      const track = fakeTrack("default", { groupId: "g-built-in", label: "Default - x" });
      const h = aliasHarness(track, INPUTS);
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      expect(engine.getSnapshot().micDeviceId).toBe("built-in");

      track.fire("ended");
      await vi.waitFor(() => expect(h.micRequests).toHaveLength(2), { interval: 2 });
      expect(h.micRequests[1]).toBe("built-in");
    });

    it("falls back to the label when the groupId does not single one out", async () => {
      const track = fakeTrack("default", { label: "Default - USB Microphone" });
      const h = aliasHarness(track, INPUTS);
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      expect(engine.getSnapshot().micDeviceId).toBe("usb-mic");
    });

    it("pins nothing — never the alias — when the real device cannot be resolved", async () => {
      const track = fakeTrack("default", { groupId: "g-unknown", label: "Something else" });
      const h = aliasHarness(track, INPUTS);
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      expect(engine.getSnapshot().micDeviceId).toBeNull();
    });

    it("judges device presence on the same concrete list the picker shows", async () => {
      const h = livenessHarness();
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      h.setMicAvailable(false);
      h.setInputs(["default", "built-in"]);
      h.fireDeviceChange();
      await vi.waitFor(
        () => expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("lost"),
        { interval: 2 },
      );
    });
  });

  describe("a successful switch clears the old microphone's failure (review finding 5)", () => {
    it("a refused microphone that is switched to a working one reports live with no error", async () => {
      let refuse = true;
      const h = harness(
        {
          liveness: FAST,
          acquireMic: async (deviceId) => {
            if (refuse) {
              refuse = false;
              throw Object.assign(new Error("Permission denied"), { name: "NotAllowedError" });
            }
            return streamOf(fakeTrack(deviceId ?? "usb-mic"));
          },
          listAudioInputs: async () => [],
          onDeviceChange: () => () => {},
        },
        undefined,
        (n) => (n === 0 ? "system" : "mic"),
      );
      engine = h.engine;
      await engine.start(RUN);
      expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("denied");

      await expect(engine.switchMic("built-in")).resolves.toBe(true);

      expect(h.state.captureStateReports.at(-1)?.channels?.mic).toBe("live");
      expect(engine.getSnapshot().errors.mic).toBeNull();
      expect(engine.getSnapshot().captureState.mic).not.toBe("denied");
    });
  });

  describe("speech after a stall on the same rig is stamped when it was said (review finding 6)", () => {
    it("re-anchors the channel clock when frames resume after a stall", async () => {
      let wall = 1_000_000;
      const h = livenessHarness({ now: () => wall, liveness: { ...FAST, frameStallMs: 2_000 } });
      engine = h.engine;
      await engine.start({ ...RUN, audioMode: "microphone" });
      for (let i = 0; i < 10; i += 1) {
        wall += 20;
        h.taps["mic"]!(quiet);
      }
      wall += 3_000; // frames stop for 3 s on the same rig, then resume
      for (let i = 0; i < 50; i += 1) {
        wall += 20;
        h.taps["mic"]!(loud);
      }
      for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1) {
        wall += 20;
        h.taps["mic"]!(quiet);
      }
      await flushMicrotasks();

      const gap = h.state.captureStateReports.flatMap((r) => r.gaps ?? [])[0]!;
      expect(gap).toMatchObject({ reason: "context-stalled" });
      const speech = h.state.submittedSegments.at(-1)!;
      // The speech began with the first frame after the hole: never before it.
      expect(speech.startedAt).toBeGreaterThanOrEqual(
        gap.endMs - DEFAULT_VAD_CONFIG.preRollMs - 2 * DEFAULT_VAD_CONFIG.frameDurationMs,
      );
      expect(speech.closedAt).toBeLessThanOrEqual(wall);
    });
  });
});

/**
 * The call recorder's tee (`onFrame`): the recorder stamps audio with the
 * time the engine hands it, and a click on a transcript line lands on that
 * audio only if both use the very same clock.
 */
describe("captureEngine.onFrame", () => {
  let engine: CaptureEngine;
  afterEach(() => engine?.stop());

  type Teed = { channel: string; frame: Float32Array; at: number };
  const collect = (target: CaptureEngine): Teed[] => {
    const teed: Teed[] = [];
    target.onFrame((channel, frame, at) => teed.push({ channel, frame: frame.slice(), at }));
    return teed;
  };

  it("stamps teed frames on the clock speech onsets use, so replay seeks land on the words", async () => {
    const h = harness();
    engine = h.engine;
    const teed = collect(engine);
    await engine.start({ ...RUN, audioMode: "microphone" });

    for (let i = 0; i < 10; i += 1) h.taps["mic"]!(quiet);
    for (let i = 0; i < 50; i += 1) h.taps["mic"]!(loud);
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1)
      h.taps["mic"]!(quiet);
    await flushMicrotasks();

    const mic = teed.filter((t) => t.channel === "mic");
    expect(mic.length).toBe(10 + 50 + DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1);
    for (let i = 1; i < mic.length; i += 1) expect(mic[i]!.at - mic[i - 1]!.at).toBeCloseTo(20, 6);
    const segment = h.state.submittedSegments[0]!;
    const onsetFrame = segment.startSample / 320;
    expect(Math.round(mic[onsetFrame]!.at)).toBe(segment.startedAt);
  });

  it("tees silence for a muted microphone, so nothing said while muted is saved", async () => {
    const h = harness();
    engine = h.engine;
    const teed = collect(engine);
    await engine.start({ ...RUN, audioMode: "microphone" });

    engine.setMicMuted(true);
    for (let i = 0; i < 5; i += 1) h.taps["mic"]!(loud);

    expect(teed).toHaveLength(5);
    for (const t of teed) expect(t.frame.every((sample) => sample === 0)).toBe(true);
  });

  it("keeps transcribing when a frame listener throws", async () => {
    const h = harness();
    engine = h.engine;
    engine.onFrame(() => {
      throw new Error("recorder broke");
    });
    await engine.start({ ...RUN, audioMode: "microphone" });

    for (let i = 0; i < 50; i += 1) h.taps["mic"]!(loud);
    for (let i = 0; i < DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1; i += 1)
      h.taps["mic"]!(quiet);
    await flushMicrotasks();

    expect(h.state.submittedSegments).toHaveLength(1);
  });

  it("stops delivering to a listener once it is removed", async () => {
    const h = harness();
    engine = h.engine;
    const teed: number[] = [];
    const off = engine.onFrame((_channel, _frame, at) => teed.push(at));
    await engine.start({ ...RUN, audioMode: "microphone" });

    h.taps["mic"]!(quiet);
    off();
    h.taps["mic"]!(quiet);

    expect(teed).toHaveLength(1);
  });
});

describe("captureEngine — live caption previews", () => {
  let engine: CaptureEngine;
  afterEach(() => engine?.stop());

  const PCM_FRAME_BYTES = 640;
  /** Frames a preview interval, and the minimum open audio, span: 600 ms each. */
  const INTERVAL_FRAMES = 30;
  const SILENCE_FRAMES = DEFAULT_VAD_CONFIG.silenceFramesToEndSegment + 1;

  /** Main's side of the setting: the fake refuses previews while it is off. */
  const allow = (h: ReturnType<typeof harness>): void => {
    h.state.settings = { ...h.state.settings, liveCaptions: true };
  };

  async function capturing(on = true) {
    const h = harness();
    allow(h);
    engine = h.engine;
    engine.setLiveCaptions(on);
    await engine.start(RUN);
    const say = (channel: "mic" | "system", frames: number, frame = loud): void => {
      for (let i = 0; i < frames; i += 1) h.taps[channel]!(frame);
    };
    return { ...h, say };
  }

  it("sends nothing before 600 ms of open audio, then at most one preview per 600 ms", async () => {
    const h = await capturing();

    h.say("system", INTERVAL_FRAMES - 1);
    expect(h.state.captionPreviews).toHaveLength(0);

    h.say("system", INTERVAL_FRAMES * 2 + 1);
    await flushMicrotasks();

    expect(
      h.state.captionPreviews.map((preview) => preview.pcm16.byteLength / PCM_FRAME_BYTES),
    ).toEqual([30, 60, 90]);
    for (const preview of h.state.captionPreviews) {
      expect(preview).toMatchObject({
        sessionId: "s1",
        engineRunId: "run",
        channel: "system",
        sequence: 0,
      });
      expect(preview.endedAt - preview.startedAt).toBe(
        (preview.pcm16.byteLength / PCM_FRAME_BYTES) * DEFAULT_VAD_CONFIG.frameDurationMs,
      );
    }
  });

  it("sends nothing again while the open segment has no new audio", async () => {
    let clock = 100_000;
    const h = harness({ now: () => clock });
    allow(h);
    engine = h.engine;
    engine.setLiveCaptions(true);
    await engine.start(RUN);

    for (let i = 0; i < INTERVAL_FRAMES; i += 1) h.taps["mic"]!(loud);
    expect(h.state.captionPreviews).toHaveLength(1);
    // Trailing silence is trimmed from a snapshot: intervals pass, the audio does not grow.
    for (let i = 0; i < 10; i += 1) {
      clock += 700;
      h.taps["mic"]!(quiet);
    }

    expect(h.state.captionPreviews).toHaveLength(1);
  });

  it("carries the sequence, onset and samples of the final that closes the same segment", async () => {
    const h = await capturing();

    for (let turn = 0; turn < 2; turn += 1) {
      h.say("system", 40);
      h.say("system", SILENCE_FRAMES, quiet);
    }
    await flushMicrotasks();

    const finals = h.state.submittedSegments;
    const previews = h.state.captionPreviews;
    expect(finals.map((segment) => segment.sequence)).toEqual([0, 1]);
    // Two per turn: at 600 ms, and once more with the rest of the words during the closing silence.
    expect(previews.map((preview) => preview.sequence)).toEqual([0, 0, 1, 1]);
    for (const preview of previews) {
      const final = finals[preview.sequence]!;
      expect(preview.startedAt).toBe(final.startedAt);
      expect(final.pcm16.subarray(0, preview.pcm16.byteLength)).toEqual(preview.pcm16);
    }
  });

  it("is off until turned on, and follows the toggle in the middle of a call", async () => {
    const h = await capturing(false);

    h.say("system", 90);
    expect(h.state.captionPreviews).toHaveLength(0);

    engine.setLiveCaptions(true);
    h.say("system", 1);
    expect(h.state.captionPreviews).toHaveLength(1);

    engine.setLiveCaptions(false);
    h.say("system", 90);
    expect(h.state.captionPreviews).toHaveLength(1);
  });

  it("submits the same segments with previews on and off", async () => {
    const submitted = async (on: boolean) => {
      const h = await capturing(on);
      h.say("system", 100);
      h.say("system", SILENCE_FRAMES, quiet);
      await flushMicrotasks();
      await engine.stop();
      return h.state.submittedSegments;
    };

    expect(await submitted(true)).toEqual(await submitted(false));
  });

  it("sends none for a muted microphone, and still sends the call audio's", async () => {
    const h = await capturing();
    engine.setMicMuted(true);

    for (let i = 0; i < 40; i += 1) h.tick(loud, loud);

    expect(h.state.captionPreviews.map((preview) => preview.channel)).toEqual(["system"]);
  });

  it("changes nothing when main refuses a preview or the call fails", async () => {
    for (const failure of [
      () => Promise.resolve({ accepted: false, reason: "live captions are off" }),
      () => Promise.reject(new Error("no handler")),
    ]) {
      const h = await capturing();
      const submitPreview = vi.fn(failure);
      window.api.transcription.submitPreview = submitPreview;

      h.say("system", 100);
      h.say("system", SILENCE_FRAMES, quiet);
      await flushMicrotasks();

      expect(submitPreview).toHaveBeenCalled();
      expect(h.state.submittedSegments).toHaveLength(1);
      expect(h.state.submittedSegments[0]).toMatchObject({ sequence: 0 });
      expect(h.state.captureStateReports.flatMap((report) => report.gaps ?? [])).toEqual([]);
      expect(engine.getSnapshot()).toMatchObject({
        isRunning: true,
        errors: { mic: null, system: null },
      });
      await engine.stop();
    }
  });

  it("previews replayed audio through the same path as a live channel", async () => {
    vi.useFakeTimers();
    try {
      const samples = new Float32Array(SEGMENT_SAMPLE_RATE * 3);
      // Two seconds of voice, then silence long enough to close the segment.
      samples.fill(DEFAULT_VAD_CONFIG.onsetRmsThreshold * 2, 0, SEGMENT_SAMPLE_RATE * 2);
      const h = harness({ now: () => Date.now() }, [
        { channel: "system", sampleRate: SEGMENT_SAMPLE_RATE, pcm16: floatTo16BitPcm(samples) },
      ]);
      allow(h);
      engine = h.engine;
      engine.setLiveCaptions(true);

      await engine.start(RUN);
      await vi.advanceTimersByTimeAsync(3_100);

      const previews = h.state.captionPreviews;
      // The fourth carries the last 200 ms of voice, sent while the silence runs.
      expect(previews.map((preview) => preview.pcm16.byteLength / PCM_FRAME_BYTES)).toEqual([
        30, 60, 90, 100,
      ]);
      expect(previews.every((preview) => preview.sequence === 0)).toBe(true);
      expect(h.state.submittedSegments).toHaveLength(1);
      expect(h.state.submittedSegments[0]).toMatchObject({ sequence: 0 });
    } finally {
      vi.useRealTimers();
    }
  });
});
