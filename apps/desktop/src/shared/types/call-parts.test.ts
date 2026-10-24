import { describe, expect, it } from "vitest";
import type { CallAudioManifest } from "./call-audio";
import {
  CONTINUE_MANUAL_WINDOW_MS,
  CONTINUE_SUGGEST_WINDOW_MS,
  MAX_CALL_AUDIO_MS,
  MAX_PARTS,
  callAudioMs,
  callDurationMs,
  canContinue,
  canSuggestContinue,
  continueRefusal,
  partAt,
  type ContinuableCall,
} from "./call-parts";

const ENDED_AT = 10_000_000;
const closed: ContinuableCall = { startedAt: ENDED_AT - 600_000, endedAt: ENDED_AT };

function withParts(count: number): ContinuableCall {
  return {
    startedAt: 0,
    endedAt: ENDED_AT,
    parts: Array.from({ length: count }, (_, index) => ({
      index,
      startedAt: index * 1_000,
      endedAt: index * 1_000 + 500,
    })),
  };
}

describe("canContinue (History's Continue call)", () => {
  it("allows a call exactly 24 h after its end, and refuses it one millisecond later", () => {
    expect(canContinue(closed, ENDED_AT + CONTINUE_MANUAL_WINDOW_MS, 0)).toBe(true);
    expect(continueRefusal(closed, ENDED_AT + CONTINUE_MANUAL_WINDOW_MS + 1, 0)).toBe(
      "window-passed",
    );
  });

  it("refuses a call still open, so a live part is never split in two", () => {
    expect(continueRefusal({ startedAt: 0, endedAt: null }, ENDED_AT, 0)).toBe("open");
  });

  it("allows a ninth resume (the tenth part) and refuses an eleventh part", () => {
    expect(canContinue(withParts(MAX_PARTS - 1), ENDED_AT, 0)).toBe(true);
    expect(continueRefusal(withParts(MAX_PARTS), ENDED_AT, 0)).toBe("max-parts");
  });

  it("refuses once the recorded audio reaches 8 h, and allows it just under", () => {
    expect(canContinue(closed, ENDED_AT, MAX_CALL_AUDIO_MS - 1)).toBe(true);
    expect(continueRefusal(closed, ENDED_AT, MAX_CALL_AUDIO_MS)).toBe("max-audio");
  });
});

describe("canSuggestContinue (Home's suggestion)", () => {
  it("suggests a call that ended exactly 2 h ago, and stops one millisecond later", () => {
    expect(canSuggestContinue(closed, ENDED_AT + CONTINUE_SUGGEST_WINDOW_MS, 0)).toBe(true);
    expect(canSuggestContinue(closed, ENDED_AT + CONTINUE_SUGGEST_WINDOW_MS + 1, 0)).toBe(false);
  });

  it("never suggests a call History would refuse", () => {
    expect(canSuggestContinue(withParts(MAX_PARTS), ENDED_AT, 0)).toBe(false);
    expect(canSuggestContinue(closed, ENDED_AT, MAX_CALL_AUDIO_MS)).toBe(false);
  });
});

describe("partAt", () => {
  const parts = [
    { index: 0, startedAt: 1_000 },
    { index: 1, startedAt: 9_000 },
  ];

  it("places an instant in the last part that started at or before it", () => {
    expect(partAt(parts, 1_000)).toEqual({ index: 0, offsetMs: 0 });
    expect(partAt(parts, 8_999)).toEqual({ index: 0, offsetMs: 7_999 });
    expect(partAt(parts, 9_000)).toEqual({ index: 1, offsetMs: 0 });
    expect(partAt(parts, 12_000)).toEqual({ index: 1, offsetMs: 3_000 });
  });

  it("clamps an instant before the first part to its start rather than a negative offset", () => {
    expect(partAt(parts, 500)).toEqual({ index: 0, offsetMs: 0 });
  });
});

describe("callAudioMs / callDurationMs", () => {
  it("sums recorded audio across parts and counts a deleted recording as none", () => {
    const manifest = {
      status: "complete",
      parts: [{ durationMs: 60_000 }, { durationMs: null }, { durationMs: 30_000 }],
    } as unknown as CallAudioManifest;
    expect(callAudioMs(manifest)).toBe(90_000);
    expect(callAudioMs({ ...manifest, status: "deleted" })).toBe(0);
    expect(callAudioMs(null)).toBe(0);
  });

  it("counts only the parts, not the hours between them", () => {
    const call: ContinuableCall = {
      startedAt: 0,
      endedAt: 20_000,
      parts: [
        { index: 0, startedAt: 0, endedAt: 5_000 },
        { index: 1, startedAt: 15_000, endedAt: 20_000 },
      ],
    };
    expect(callDurationMs(call)).toBe(10_000);
    expect(callDurationMs({ startedAt: 0, endedAt: null }, 4_000)).toBe(4_000);
  });
});
