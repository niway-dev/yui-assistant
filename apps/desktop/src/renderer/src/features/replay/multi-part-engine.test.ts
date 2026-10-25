import { describe, expect, it } from "vitest";
import { createMockReplayEngine, type MockReplayEngine } from "./engine/mock-replay-engine";
import { createMultiPartEngine } from "./multi-part-engine";

function rig() {
  const first = createMockReplayEngine({
    durationMs: 10_000,
    tracks: ["me", "them"],
    tickMs: null,
  });
  const second = createMockReplayEngine({
    durationMs: 5_000,
    tracks: ["me", "them"],
    tickMs: null,
  });
  const engine = createMultiPartEngine([
    { offsetMs: 0, durationMs: 10_000, engine: first },
    { offsetMs: 10_000, durationMs: 5_000, engine: second },
  ]);
  return { first, second, engine };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function calls(mock: MockReplayEngine): string[] {
  return [...mock.calls];
}

describe("createMultiPartEngine", () => {
  it("reports the sum of the parts as the duration, never the hours between them", async () => {
    const { engine } = rig();
    await engine.load();
    expect(engine.snapshot()).toMatchObject({ durationMs: 15_000, positionMs: 0, state: "ready" });
  });

  it("maps a global seek into the right part and its local position", async () => {
    const { first, second, engine } = rig();
    await engine.load();
    await engine.seek(12_500);
    expect(calls(second)).toContain("seek:2500");
    expect(engine.snapshot().positionMs).toBe(12_500);
    await engine.seek(4_000);
    expect(calls(first)).toContain("seek:4000");
    expect(engine.snapshot().positionMs).toBe(4_000);
  });

  it("puts a boundary in the part that starts there", async () => {
    const { second, engine } = rig();
    await engine.load();
    await engine.seek(10_000);
    expect(calls(second)).toContain("seek:0");
    expect(engine.snapshot().positionMs).toBe(10_000);
  });

  it("chains into the next part from its start when a part ends, and keeps playing", async () => {
    const { first, second, engine } = rig();
    await engine.load();
    await engine.seek(9_000);
    await engine.play();
    first.advance(1_000);
    await settle();
    expect(calls(second).slice(-2)).toEqual(["seek:0", "play"]);
    expect(engine.snapshot()).toMatchObject({ state: "playing", positionMs: 10_000 });
    second.advance(2_000);
    expect(engine.snapshot().positionMs).toBe(12_000);
  });

  it("ends once the last part ends, and Play then starts over from part 1", async () => {
    const { first, second, engine } = rig();
    await engine.load();
    await engine.seek(14_000);
    await engine.play();
    second.advance(1_000);
    await settle();
    expect(engine.snapshot()).toMatchObject({ state: "ended", positionMs: 15_000 });
    await engine.play();
    expect(calls(first).slice(-2)).toEqual(["seek:0", "play"]);
    expect(engine.snapshot()).toMatchObject({ state: "playing", positionMs: 0 });
  });

  it("keeps playing across a seek into another part, and pauses the part it left", async () => {
    const { first, second, engine } = rig();
    await engine.load();
    await engine.play();
    await engine.seek(11_000);
    expect(calls(first).at(-1)).toBe("pause");
    expect(calls(second).slice(-2)).toEqual(["seek:1000", "play"]);
    expect(engine.snapshot().state).toBe("playing");
  });

  it("sends mixer changes to every part, so a part switch keeps what the person set", async () => {
    const { first, second, engine } = rig();
    await engine.load();
    engine.setMuted("them", true);
    engine.setRate(1.5);
    expect(first.snapshot()).toMatchObject({ rate: 1.5, tracks: { them: { muted: true } } });
    expect(second.snapshot()).toMatchObject({ rate: 1.5, tracks: { them: { muted: true } } });
  });

  it("hands a loop to the part it starts in, in that part's local time", async () => {
    const { first, second, engine } = rig();
    await engine.load();
    await engine.seek(11_000);
    engine.setLoop([11_000, 12_000]);
    expect(second.snapshot().loop).toEqual([1_000, 2_000]);
    expect(first.snapshot().loop).toBeNull();
    expect(engine.snapshot().loop).toEqual([11_000, 12_000]);
  });
});
