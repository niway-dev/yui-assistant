import { describe, expect, it } from "vitest";
import { SEGMENT_END_REASONS, isSegmentEndReason } from "./transcription";

describe("transcription contracts", () => {
  it("recognises exactly the three end reasons", () => {
    expect(SEGMENT_END_REASONS).toEqual(["silence", "max-length", "flush"]);
    expect(isSegmentEndReason("flush")).toBe(true);
    expect(isSegmentEndReason("timeout")).toBe(false);
  });
});
