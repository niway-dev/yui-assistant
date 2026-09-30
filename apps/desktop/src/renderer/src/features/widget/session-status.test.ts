import { describe, expect, it } from "vitest";
import { deriveSessionStatusKind } from "./session-status";

describe("deriveSessionStatusKind", () => {
  it("defaults to listening", () => {
    expect(deriveSessionStatusKind({ askStatus: "idle", processing: 0, paused: false })).toBe(
      "listening",
    );
  });

  it("reads paused when capture is paused and nothing else is happening", () => {
    expect(deriveSessionStatusKind({ askStatus: "idle", processing: 0, paused: true })).toBe(
      "paused",
    );
  });

  it("reads transcribing while segments are queued or in flight", () => {
    expect(deriveSessionStatusKind({ askStatus: "idle", processing: 3, paused: false })).toBe(
      "transcribing",
    );
  });

  it("reads thinking while an answer is being generated", () => {
    expect(deriveSessionStatusKind({ askStatus: "answering", processing: 0, paused: false })).toBe(
      "thinking",
    );
  });

  /** Spec: "answer generation wins over transcribing" when both are true at once. */
  it("prefers thinking over transcribing when both are true", () => {
    expect(deriveSessionStatusKind({ askStatus: "answering", processing: 5, paused: false })).toBe(
      "thinking",
    );
  });

  it("reads ready once an answer has arrived and nothing is transcribing", () => {
    expect(deriveSessionStatusKind({ askStatus: "ready", processing: 0, paused: false })).toBe(
      "ready",
    );
  });

  it("prefers transcribing over a stale ready while new segments are still processing", () => {
    expect(deriveSessionStatusKind({ askStatus: "ready", processing: 2, paused: false })).toBe(
      "transcribing",
    );
  });

  it("prefers ready over paused — a result waiting to be seen outranks the quiet paused state", () => {
    expect(deriveSessionStatusKind({ askStatus: "ready", processing: 0, paused: true })).toBe(
      "ready",
    );
  });

  /** A failure is always the most urgent thing to surface, over every other signal. */
  it("reads failed over everything else", () => {
    expect(deriveSessionStatusKind({ askStatus: "error", processing: 4, paused: true })).toBe(
      "failed",
    );
  });
});
