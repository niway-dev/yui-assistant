import { describe, expect, it } from "vitest";
import { createMockReplayEngine } from "./mock-replay-engine";

describe("mock replay engine", () => {
  it("advances only while playing, scaled by the rate", async () => {
    const engine = createMockReplayEngine({ durationMs: 10_000, tracks: ["me"], tickMs: null });
    await engine.load();
    engine.advance(1_000);
    expect(engine.snapshot().positionMs).toBe(0);
    await engine.play();
    engine.setRate(2);
    engine.advance(1_000);
    expect(engine.snapshot().positionMs).toBe(2_000);
  });

  it("loops a segment and ends at the duration", async () => {
    const engine = createMockReplayEngine({ durationMs: 5_000, tracks: ["me"], tickMs: null });
    await engine.play();
    engine.setLoop([1_000, 2_000]);
    await engine.seek(1_900);
    engine.advance(200);
    expect(engine.snapshot().positionMs).toBe(1_000);
    engine.setLoop(null);
    engine.advance(10_000);
    expect(engine.snapshot()).toMatchObject({ positionMs: 5_000, state: "ended" });
  });

  it("clamps seeks and leaves absent tracks absent", async () => {
    const engine = createMockReplayEngine({ durationMs: 5_000, tracks: ["me"], tickMs: null });
    await engine.seek(9_999);
    expect(engine.snapshot().positionMs).toBe(5_000);
    engine.setMuted("them", true);
    expect(engine.snapshot().tracks.them).toBeUndefined();
  });
});
