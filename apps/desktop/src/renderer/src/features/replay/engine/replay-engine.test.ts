import { describe, expect, it } from "vitest";
import type { CallAudioTrack, ReplayEngineState } from "@shared/types/call-audio";
import {
  FakeAudioContext,
  FakeDecoder,
  FakeTrackDecoder,
  fakeManifest,
  manualTicker,
  settle,
  type FakeTrackOptions,
} from "./engine-test-doubles";
import { createReplayEngine } from "./replay-engine";
import { START_LEAD_S } from "./scheduler";

const SOURCE = { size: () => Promise.resolve(0), read: () => Promise.resolve(new Uint8Array()) };

function setup(
  options: {
    durationMs?: number;
    tracks?: CallAudioTrack[];
    track?: Partial<FakeTrackOptions>;
    openError?: Error;
  } = {},
) {
  const durationMs = options.durationMs ?? 10_000;
  const tracks = options.tracks ?? ["me", "them"];
  const ctx = new FakeAudioContext();
  const ticker = manualTicker();
  const trackDecoders = tracks.map(() => new FakeTrackDecoder({ durationMs, ...options.track }));
  const decoder = new FakeDecoder(durationMs, trackDecoders);
  let opened = 0;
  const engine = createReplayEngine({
    source: SOURCE,
    manifest: fakeManifest(durationMs, tracks),
    partIndex: 0,
    createAudioContext: () => ctx,
    openDecoder: () => {
      opened += 1;
      return options.openError ? Promise.reject(options.openError) : Promise.resolve(decoder);
    },
    startTicker: ticker.start,
  });
  const states: ReplayEngineState[] = [];
  engine.subscribe((snap) => {
    if (states.at(-1) !== snap.state) states.push(snap.state);
  });
  /** Advances the audio clock by `seconds` and lets the engine tick and decode. */
  const advance = async (seconds: number) => {
    ctx.advance(seconds);
    ticker.tick();
    await settle();
  };
  return { engine, ctx, ticker, decoder, trackDecoders, states, advance, opened: () => opened };
}

describe("createReplayEngine", () => {
  it("goes idle -> loading -> ready and decodes the first block of both tracks", async () => {
    const { engine, states, trackDecoders, opened } = setup();
    expect(engine.snapshot().state).toBe("idle");
    await engine.load();
    expect(states).toEqual(["loading", "ready"]);
    expect(opened()).toBe(1);
    expect(trackDecoders.map((t) => t.yielded)).toEqual([1, 1]);
    expect(engine.snapshot()).toMatchObject({
      state: "ready",
      positionMs: 0,
      durationMs: 10_000,
      rate: 1,
      tracks: { me: { gain: 1, muted: false }, them: { gain: 1, muted: false } },
      solo: null,
      loop: null,
      error: null,
    });
  });

  it("loads once even when load() and play() race", async () => {
    const { engine, opened } = setup();
    await Promise.all([engine.load(), engine.play()]);
    expect(opened()).toBe(1);
  });

  it("starts both tracks on the same anchor and reads the position from the audio clock", async () => {
    const { engine, ctx, advance } = setup();
    await engine.load();
    await engine.play();
    expect(engine.snapshot().state).toBe("playing");
    const first = ctx
      .live()
      .filter((s) => s.started?.offset === 0 && s.started.when === START_LEAD_S);
    expect(first).toHaveLength(2);
    // The two lane sources go to different lane gains, which both feed the master.
    expect(new Set(first.map((s) => s.connectedTo[0]))).toHaveProperty("size", 2);
    await advance(START_LEAD_S + 1.5);
    expect(engine.snapshot().positionMs).toBeCloseTo(1_500);
  });

  it("keeps about the lookahead decoded and no more", async () => {
    const { engine, trackDecoders, advance } = setup({ durationMs: 4 * 3_600_000 });
    await engine.play();
    for (let i = 0; i < 40; i += 1) await advance(0.5);
    // 20 s played: the lane holds ~3 s ahead plus the current block, never the whole call.
    for (const track of trackDecoders) expect(track.yielded).toBeLessThanOrEqual(20 + 3 + 2);
    for (const track of trackDecoders) expect(track.yielded).toBeGreaterThanOrEqual(20 + 3);
  });

  it("holds the position on pause and resumes mid-block with an offset", async () => {
    const { engine, ctx, advance } = setup();
    await engine.play();
    await advance(START_LEAD_S + 0.4);
    engine.pause();
    expect(engine.snapshot().state).toBe("paused");
    expect(ctx.live()).toHaveLength(0);
    const held = engine.snapshot().positionMs;
    expect(held).toBeCloseTo(400);
    await advance(5);
    expect(engine.snapshot().positionMs).toBe(held);
    await engine.play();
    const resumed = ctx.live().filter((s) => s.started && s.started.offset > 0);
    expect(resumed).toHaveLength(2);
    expect(resumed[0]?.started?.offset).toBeCloseTo(0.4);
  });

  it("seeks while playing: stops the old audio, decodes from the pre-roll keyframe, keeps playing", async () => {
    const { engine, ctx, trackDecoders, advance } = setup();
    await engine.play();
    await advance(START_LEAD_S + 0.5);
    const before = ctx.live();
    await engine.seek(5_000);
    expect(before.every((s) => s.stopped)).toBe(true);
    for (const track of trackDecoders) expect(track.blockStarts.at(-1)).toBe(4_920);
    expect(engine.snapshot()).toMatchObject({ state: "playing", positionMs: 5_000 });
    const restarted = ctx.live().filter((s) => s.started?.offset && s.started.offset > 0);
    expect(restarted.map((s) => s.started?.offset)).toEqual([0.08, 0.08]);
    await advance(START_LEAD_S + 1);
    expect(engine.snapshot().positionMs).toBeCloseTo(6_000);
  });

  it("holds the target while a seek is decoding instead of running off the clock", async () => {
    const { engine, ctx } = setup();
    await engine.play();
    const pending = engine.seek(7_000);
    ctx.advance(2);
    expect(engine.snapshot().positionMs).toBe(7_000);
    await pending;
  });

  it("only the last of several quick seeks wins", async () => {
    const { engine, ctx, trackDecoders } = setup();
    await engine.play();
    const seeks = [engine.seek(2_000), engine.seek(6_000), engine.seek(8_000)];
    await Promise.all(seeks);
    expect(engine.snapshot().positionMs).toBe(8_000);
    // Only the 8 s seek's audio is live: one pre-roll block per lane (offset 80 ms), then whole blocks.
    const live = ctx.live();
    expect(live.filter((s) => (s.started?.offset ?? 0) > 0).map((s) => s.started?.offset)).toEqual([
      0.08, 0.08,
    ]);
    for (const track of trackDecoders) expect(track.blockStarts).toEqual([0, 7_920]); // superseded seeks never start decoding
    expect(live.every((s) => (s.buffer?.length ?? 0) > 0)).toBe(true);
  });

  it("wraps a loop back to its start and stops the audio at the loop end", async () => {
    const { engine, ctx, advance } = setup();
    await engine.load();
    await engine.seek(2_000);
    engine.setLoop([2_000, 2_600]);
    await engine.play();
    const tails = ctx.live().map((s) => s.started?.duration);
    expect(tails[0]).toBeCloseTo(0.6);
    await advance(START_LEAD_S + 0.65);
    await settle();
    expect(engine.snapshot()).toMatchObject({ state: "playing", loop: [2_000, 2_600] });
    expect(engine.snapshot().positionMs).toBeCloseTo(2_000);
  });

  it("ends at the duration and plays again from the start", async () => {
    const { engine, advance, states } = setup({ durationMs: 2_000 });
    await engine.play();
    await advance(START_LEAD_S + 2.1);
    expect(engine.snapshot()).toMatchObject({ state: "ended", positionMs: 2_000 });
    await engine.play();
    expect(engine.snapshot().state).toBe("playing");
    expect(engine.snapshot().positionMs).toBe(0);
    expect(states).toEqual(["loading", "ready", "playing", "ended", "playing"]);
  });

  it("changes rate without a re-decode and runs the clock faster", async () => {
    const { engine, ctx, trackDecoders, advance } = setup();
    await engine.play();
    await advance(START_LEAD_S + 1);
    const decodes = trackDecoders[0]?.blockStarts.length;
    engine.setRate(2);
    expect(trackDecoders[0]?.blockStarts.length).toBe(decodes);
    expect(ctx.live().every((s) => s.playbackRate.value === 2)).toBe(true);
    await advance(START_LEAD_S + 1);
    expect(engine.snapshot()).toMatchObject({ rate: 2 });
    expect(engine.snapshot().positionMs).toBeCloseTo(3_000);
  });

  it("ramps lane gains for mute and solo in 10 ms", async () => {
    const { engine, ctx } = setup();
    await engine.load();
    const [, meGain, themGain] = ctx.gains;
    engine.setMuted("me", true);
    expect(meGain?.gain.targets.at(-1)).toMatchObject({ target: 0, timeConstant: 0.01 });
    expect(themGain?.gain.value).toBe(1);
    engine.setMuted("me", false);
    engine.setSolo("them");
    expect(meGain?.gain.value).toBe(0);
    expect(themGain?.gain.value).toBe(1);
    engine.setGain("them", 0.3);
    expect(themGain?.gain.value).toBe(0.3);
    expect(engine.snapshot()).toMatchObject({
      solo: "them",
      tracks: { me: { muted: false }, them: { gain: 0.3 } },
    });
  });

  it("serves a mic-only call with one lane and ignores the missing track", async () => {
    const { engine, ctx } = setup({ tracks: ["me"] });
    await engine.play();
    expect(Object.keys(engine.snapshot().tracks)).toEqual(["me"]);
    engine.setSolo("them");
    expect(engine.snapshot().solo).toBeNull();
    expect(ctx.live()).toHaveLength(1);
  });

  it("reports an error state when the file cannot be opened", async () => {
    const { engine, states } = setup({
      openError: new Error("This computer cannot decode the call audio (opus)."),
    });
    await engine.load();
    expect(states).toEqual(["loading", "error"]);
    expect(engine.snapshot().error).toBe("This computer cannot decode the call audio (opus).");
    await engine.play();
    expect(engine.snapshot().state).toBe("error");
  });

  it("stops and reports an error when decoding fails mid-call", async () => {
    const { engine, ctx, advance } = setup({ track: { failAtMs: 3_000 } });
    await engine.play();
    await advance(START_LEAD_S + 0.5);
    await advance(0.1);
    expect(engine.snapshot()).toMatchObject({ state: "error", error: "Opus decode failed" });
    expect(ctx.live()).toHaveLength(0);
  });

  it("dispose stops audio, cancels decoding, closes the context and goes quiet", async () => {
    const { engine, ctx, decoder, trackDecoders, ticker } = setup();
    await engine.play();
    let calls = 0;
    engine.subscribe(() => (calls += 1));
    engine.dispose();
    await settle();
    expect(ctx.live()).toHaveLength(0);
    expect(ctx.closed).toBe(true);
    expect(decoder.disposed).toBe(true);
    expect(ticker.stopped()).toBe(true);
    for (const track of trackDecoders) expect(track.returned).toBeGreaterThanOrEqual(1);
    await engine.play();
    engine.setMuted("me", true);
    expect(calls).toBe(0);
    expect(engine.snapshot().state).toBe("idle");
  });

  it("a seek before load lands where loading starts", async () => {
    const { engine, trackDecoders } = setup();
    await engine.seek(4_000);
    await engine.load();
    expect(engine.snapshot().positionMs).toBe(4_000);
    expect(trackDecoders[0]?.blockStarts).toEqual([3_920]);
  });
});
