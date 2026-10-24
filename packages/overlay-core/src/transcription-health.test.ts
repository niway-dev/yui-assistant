import { describe, expect, it } from "vitest";
import {
  CAPTURE_REPORT_STALE_MS,
  DEGRADED_WINDOW_MS,
  deriveTranscriptionHealth,
  type ChannelHealth,
  type HealthInputs,
  type TranscriptionHealth,
} from "./transcription-health";

const NOW = 1_000_000;

function inputs(over: Partial<HealthInputs> = {}): HealthInputs {
  return {
    now: NOW,
    session: true,
    engine: { status: "ready", restarting: false, downReason: null },
    capture: {
      running: true,
      reportedAt: NOW - 500,
      channels: { mic: "live", system: "live" },
    },
    lastLoss: null,
    lost: { segments: 0, ms: 0, lastAt: null },
    lastSpeechAt: null,
    ...over,
  };
}

const channels = (mic: ChannelHealth, system: ChannelHealth) => ({ mic, system });

describe("deriveTranscriptionHealth — one row per state (spec §4.1)", () => {
  it("stopped: no session", () => {
    expect(deriveTranscriptionHealth(inputs({ session: false }), null).state).toBe("stopped");
  });

  it("paused: the person paused capture", () => {
    const h = deriveTranscriptionHealth(
      inputs({ capture: { running: false, reportedAt: NOW, channels: channels("off", "off") } }),
      null,
    );
    expect(h).toMatchObject({ state: "paused", reason: null, action: null });
  });

  it("starting: the first generation is preparing", () => {
    const h = deriveTranscriptionHealth(
      inputs({ engine: { status: "preparing", restarting: false, downReason: null } }),
      null,
    );
    expect(h.state).toBe("starting");
  });

  it("recovering: a later generation is preparing after a crash", () => {
    const h = deriveTranscriptionHealth(
      inputs({ engine: { status: "preparing", restarting: true, downReason: null } }),
      null,
    );
    expect(h).toMatchObject({ state: "recovering", reason: "engine-crashed" });
  });

  it("recovering: says a wedge was a wedge", () => {
    const h = deriveTranscriptionHealth(
      inputs({
        engine: {
          status: "preparing",
          restarting: true,
          restartReason: "engine-wedged",
          downReason: null,
        },
      }),
      null,
    );
    expect(h).toMatchObject({ state: "recovering", reason: "engine-wedged" });
  });

  it("recovering: capture is re-acquiring every wanted channel", () => {
    const h = deriveTranscriptionHealth(
      inputs({ capture: { running: true, reportedAt: NOW, channels: channels("lost", "off") } }),
      null,
    );
    expect(h).toMatchObject({ state: "recovering", reason: "all-inputs-lost" });
  });

  it("down: the model is missing, with the download action", () => {
    const h = deriveTranscriptionHealth(
      inputs({ engine: { status: "error", restarting: false, downReason: "model-missing" } }),
      null,
    );
    expect(h).toMatchObject({ state: "down", reason: "model-missing", action: "download-model" });
  });

  it("down: the engine stopped, with the retry action", () => {
    const h = deriveTranscriptionHealth(
      inputs({ engine: { status: "error", restarting: false, downReason: "engine-crashed" } }),
      null,
    );
    expect(h).toMatchObject({ state: "down", reason: "engine-crashed", action: "retry-engine" });
  });

  it("down: a mode with no engine sends the person to Settings", () => {
    const h = deriveTranscriptionHealth(
      inputs({ engine: { status: "error", restarting: false, downReason: "mode-not-built" } }),
      null,
    );
    expect(h).toMatchObject({ state: "down", reason: "mode-not-built", action: "open-settings" });
  });

  it("down: every wanted channel was refused", () => {
    const h = deriveTranscriptionHealth(
      inputs({ capture: { running: false, reportedAt: NOW, channels: channels("denied", "off") } }),
      null,
    );
    expect(h).toMatchObject({
      state: "down",
      reason: "permission-denied",
      action: "open-permissions",
    });
  });

  it("down: capture could not start any wanted channel", () => {
    const h = deriveTranscriptionHealth(
      inputs({ capture: { running: false, reportedAt: NOW, channels: channels("lost", "lost") } }),
      null,
    );
    expect(h).toMatchObject({ state: "down", reason: "all-inputs-lost" });
  });

  it("degraded: audio was lost within the last 60 s", () => {
    const h = deriveTranscriptionHealth(
      inputs({
        lastLoss: { at: NOW - 10_000, reason: "falling-behind" },
        lost: { segments: 1, ms: 12_000, lastAt: NOW - 10_000 },
      }),
      null,
    );
    expect(h).toMatchObject({
      state: "degraded",
      reason: "falling-behind",
      lost: { segments: 1, ms: 12_000 },
    });
  });

  it("degraded: one wanted channel is lost while the other is live", () => {
    const h = deriveTranscriptionHealth(
      inputs({ capture: { running: true, reportedAt: NOW, channels: channels("lost", "live") } }),
      null,
    );
    expect(h).toMatchObject({ state: "degraded", reason: "input-lost" });
  });

  it("degraded: one wanted channel is silent while the other is live", () => {
    const h = deriveTranscriptionHealth(
      inputs({ capture: { running: true, reportedAt: NOW, channels: channels("silent", "live") } }),
      null,
    );
    expect(h).toMatchObject({ state: "degraded", reason: "input-silent" });
  });

  it("a muted channel is the person's choice: live with the other channel, never degraded", () => {
    const h = deriveTranscriptionHealth(
      inputs({ capture: { running: true, reportedAt: NOW, channels: channels("muted", "live") } }),
      null,
    );
    expect(h).toMatchObject({ state: "live", reason: null });
    expect(h.channels).toEqual({ mic: "muted", system: "live" });
  });

  it("a stale report keeps a muted channel muted rather than marking it lost", () => {
    const h = deriveTranscriptionHealth(
      inputs({
        capture: {
          running: true,
          reportedAt: NOW - CAPTURE_REPORT_STALE_MS - 1,
          channels: channels("muted", "live"),
        },
      }),
      null,
    );
    expect(h.channels).toEqual({ mic: "muted", system: "lost" });
  });

  it("live: engine ready, every wanted channel delivering, nothing lost recently", () => {
    const h = deriveTranscriptionHealth(inputs(), null);
    expect(h).toMatchObject({ state: "live", reason: null, action: null });
    expect(h.channels).toEqual({ mic: "live", system: "live" });
  });

  /**
   * ADR-0035 point 3: "Listening" needs the engine ready *and* frames arriving
   * on every wanted channel. Before the capture owner said anything, the
   * second half is unknown — so this is still starting, not live (review
   * finding 3; this row used to read `live`).
   */
  it("starting, not live, before capture has reported anything", () => {
    expect(deriveTranscriptionHealth(inputs({ capture: null }), null)).toMatchObject({
      state: "starting",
      reason: null,
    });
  });

  it("starting while a wanted channel is still being acquired", () => {
    const h = deriveTranscriptionHealth(
      inputs({
        capture: { running: true, reportedAt: NOW - 100, channels: channels("live", "wanted") },
      }),
      null,
    );
    expect(h.state).toBe("starting");
  });
});

describe("deriveTranscriptionHealth — rules across rows", () => {
  it("degraded decays to live once 60 s pass with no new loss; the count stays", () => {
    const loss = {
      lastLoss: { at: NOW - DEGRADED_WINDOW_MS, reason: "segment-failed" as const },
      lost: { segments: 2, ms: 3_000, lastAt: NOW - DEGRADED_WINDOW_MS },
    };
    const h = deriveTranscriptionHealth(inputs(loss), null);
    expect(h.state).toBe("live");
    expect(h.lost).toEqual({ segments: 2, ms: 3_000, lastAt: NOW - DEGRADED_WINDOW_MS });
  });

  it("down beats every other input", () => {
    const h = deriveTranscriptionHealth(
      inputs({
        engine: { status: "error", restarting: false, downReason: "crash-loop" },
        capture: { running: false, reportedAt: NOW, channels: channels("off", "off") },
        lastLoss: { at: NOW, reason: "falling-behind" },
      }),
      null,
    );
    expect(h.state).toBe("down");
  });

  it("a capture report older than 3 s marks the wanted channels lost", () => {
    const h = deriveTranscriptionHealth(
      inputs({
        capture: {
          running: true,
          reportedAt: NOW - CAPTURE_REPORT_STALE_MS - 1,
          channels: channels("live", "off"),
        },
      }),
      null,
    );
    expect(h.channels).toEqual({ mic: "lost", system: "off" });
    expect(h).toMatchObject({ state: "recovering", reason: "all-inputs-lost" });
  });

  it("paused beats degraded", () => {
    const h = deriveTranscriptionHealth(
      inputs({
        capture: { running: false, reportedAt: NOW, channels: channels("off", "off") },
        lastLoss: { at: NOW - 1_000, reason: "falling-behind" },
      }),
      null,
    );
    expect(h.state).toBe("paused");
  });

  it("keeps `since` while the state and reason hold, and moves it on a change", () => {
    const at = (now: number) => ({
      now,
      capture: { running: true, reportedAt: now, channels: channels("live", "live") },
    });
    const first = deriveTranscriptionHealth(inputs(at(NOW)), null);
    const same = deriveTranscriptionHealth(inputs(at(NOW + 5_000)), first);
    expect(same.since).toBe(NOW);
    const changed: TranscriptionHealth = deriveTranscriptionHealth(
      inputs({
        ...at(NOW + 6_000),
        engine: { status: "error", restarting: false, downReason: "engine-crashed" },
      }),
      same,
    );
    expect(changed.since).toBe(NOW + 6_000);
  });

  it("carries lastSpeechAt through every state, for 'transcript stopped at 10:32'", () => {
    const h = deriveTranscriptionHealth(
      inputs({
        lastSpeechAt: 123,
        engine: { status: "error", restarting: false, downReason: "engine-crashed" },
      }),
      null,
    );
    expect(h.lastSpeechAt).toBe(123);
  });
});
