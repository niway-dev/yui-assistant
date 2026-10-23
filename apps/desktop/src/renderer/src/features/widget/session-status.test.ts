import { describe, expect, it } from "vitest";
import { deriveSessionStatusKind, sessionStatusLabelKey } from "./session-status";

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

describe("deriveSessionStatusKind with transcription health (ADR-0035)", () => {
  const base = { askStatus: "idle" as const, processing: 0, paused: false };

  it("never says listening over a down engine, and down outranks an Ask failure and a ready answer", () => {
    expect(deriveSessionStatusKind({ ...base, health: "down" })).toBe("down");
    expect(deriveSessionStatusKind({ ...base, askStatus: "error", health: "down" })).toBe("down");
    expect(deriveSessionStatusKind({ ...base, askStatus: "ready", health: "down" })).toBe("down");
  });

  it("orders the rest: failed, thinking, recovering, transcribing, degraded, ready, paused, starting, listening", () => {
    expect(deriveSessionStatusKind({ ...base, askStatus: "error", health: "recovering" })).toBe(
      "failed",
    );
    expect(deriveSessionStatusKind({ ...base, askStatus: "answering", health: "recovering" })).toBe(
      "thinking",
    );
    expect(deriveSessionStatusKind({ ...base, processing: 2, health: "recovering" })).toBe(
      "recovering",
    );
    expect(deriveSessionStatusKind({ ...base, processing: 2, health: "degraded" })).toBe(
      "transcribing",
    );
    expect(deriveSessionStatusKind({ ...base, askStatus: "ready", health: "degraded" })).toBe(
      "degraded",
    );
    expect(deriveSessionStatusKind({ ...base, paused: true, health: "starting" })).toBe("paused");
    expect(deriveSessionStatusKind({ ...base, health: "starting" })).toBe("starting");
    expect(deriveSessionStatusKind({ ...base, health: "live" })).toBe("listening");
  });

  /**
   * The renderer starts from `STOPPED_HEALTH` before main has said anything,
   * and main reports `stopped` when no run exists. Neither is "Listening"
   * (review finding 3): only `live` is.
   */
  it("never says listening for a stopped or paused health", () => {
    expect(deriveSessionStatusKind({ ...base, health: "stopped" })).toBe("stopped");
    expect(deriveSessionStatusKind({ ...base, health: "paused" })).toBe("paused");
    expect(deriveSessionStatusKind({ ...base, askStatus: "ready", health: "stopped" })).toBe(
      "ready",
    );
    expect(sessionStatusLabelKey("stopped", null)).toBe("widget.statusStopped");
  });

  it("says it is saving the last words from Stop until the session closes, over everything", () => {
    expect(
      deriveSessionStatusKind({ ...base, saving: true, health: "down", askStatus: "error" }),
    ).toBe("saving");
  });

  it("names a lost microphone instead of a generic degraded label", () => {
    expect(
      sessionStatusLabelKey("degraded", {
        reason: "input-lost",
        channels: { mic: "lost", system: "live" },
      }),
    ).toBe("widget.statusMicLost");
    expect(
      sessionStatusLabelKey("degraded", {
        reason: "falling-behind",
        channels: { mic: "live", system: "live" },
      }),
    ).toBe("widget.statusDegraded");
  });

  it("ranks muted after paused and before stopped and listening", () => {
    expect(deriveSessionStatusKind({ ...base, muted: true })).toBe("muted");
    expect(deriveSessionStatusKind({ ...base, muted: true, paused: true })).toBe("paused");
    expect(deriveSessionStatusKind({ ...base, muted: true, health: "stopped" })).toBe("muted");
    expect(deriveSessionStatusKind({ ...base, muted: true, askStatus: "ready" })).toBe("ready");
    expect(sessionStatusLabelKey("muted", null)).toBe("widget.statusMuted");
  });
});
