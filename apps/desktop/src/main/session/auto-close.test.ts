import type { SessionEvent } from "@invisible-assistant/overlay-core/session-context";
import { describe, expect, it, vi } from "vitest";
import {
  AUTO_CLOSE_PART_MS,
  AUTO_CLOSE_SLEEP_MS,
  DEFAULT_LLM_MODEL_ID,
  type AudioMode,
  type CurrentSession,
  type PartEndReason,
} from "@shared/types";
import { registerSessionAutoClose } from "./auto-close";

vi.mock("../observability/log", () => ({ log: vi.fn(), logError: vi.fn() }));

function session(
  overrides: Partial<CurrentSession> = {},
  audioMode: AudioMode = "both",
): CurrentSession {
  return {
    sessionId: "s1",
    profileSlug: "acme",
    startedAt: 0,
    partIndex: 0,
    partStartedAt: 0,
    settings: {
      audioMode,
      captureDisplayId: null,
      transcriptionMode: "local-parakeet",
      answers: {
        version: 1,
        tier: "LOCAL",
        vendor: "LLAMA_CPP",
        modelId: DEFAULT_LLM_MODEL_ID,
        localModelId: DEFAULT_LLM_MODEL_ID,
      },
    },
    ...overrides,
  };
}

function harness(initial: CurrentSession | null) {
  let clock = 0;
  let current = initial;
  const power = new Map<string, () => void>();
  const timers: { fn: () => void; at: number; cleared: boolean }[] = [];
  const appended: SessionEvent[] = [];
  const closed: PartEndReason[] = [];
  const autoClose = registerSessionAutoClose({
    powerMonitor: { on: (event, listener) => power.set(event, listener) },
    getCurrentSession: () => current,
    appendEvent: async (event) => {
      appended.push(event);
    },
    close: async (reason) => {
      closed.push(reason);
      current = null;
    },
    now: () => clock,
    setTimer: (fn, ms) => {
      const timer = { fn, at: clock + ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (handle) => {
      (handle as { cleared: boolean }).cleared = true;
    },
  });
  return {
    autoClose,
    appended,
    closed,
    set: (next: CurrentSession | null) => {
      current = next;
    },
    advance: (ms: number) => {
      clock += ms;
      for (const timer of timers) {
        if (!timer.cleared && timer.at <= clock) {
          timer.cleared = true;
          timer.fn();
        }
      }
    },
    sleep: async (ms: number) => {
      power.get("suspend")?.();
      clock += ms;
      power.get("resume")?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

describe("registerSessionAutoClose", () => {
  it("closes a part that reaches 8 h, so a call left open never records for days", async () => {
    const h = harness(session());
    h.autoClose.sync();
    h.advance(AUTO_CLOSE_PART_MS - 1);
    expect(h.closed).toEqual([]);
    h.advance(1);
    await Promise.resolve();
    expect(h.closed).toEqual(["part-limit"]);
    expect(h.appended).toEqual([]);
  });

  it("counts the 8 h from the resumed part's start, not from the call's first start", async () => {
    const h = harness(session({ startedAt: 0, partIndex: 1, partStartedAt: 3_600_000 }));
    h.advance(3_600_000);
    h.autoClose.sync();
    h.advance(AUTO_CLOSE_PART_MS - 1);
    expect(h.closed).toEqual([]);
    h.advance(1);
    await Promise.resolve();
    expect(h.closed).toEqual(["part-limit"]);
  });

  it("never closes a later part on the timer armed for an earlier one", async () => {
    const h = harness(session());
    h.autoClose.sync();
    h.set(null);
    h.autoClose.sync();
    h.set(session({ partIndex: 1, partStartedAt: 0 }));
    // Same session, new part: the old timer is gone, a new one starts.
    h.advance(AUTO_CLOSE_PART_MS);
    await Promise.resolve();
    expect(h.closed).toEqual([]);
  });

  it("closes the part after a sleep longer than 30 min, with a gap per captured channel", async () => {
    const h = harness(session());
    h.advance(60_000);
    await h.sleep(AUTO_CLOSE_SLEEP_MS + 1);
    expect(h.closed).toEqual(["sleep"]);
    expect(h.appended).toEqual([
      {
        kind: "gap",
        t: 60_000,
        channel: "mic",
        durationMs: AUTO_CLOSE_SLEEP_MS + 1,
        reason: "mac-asleep",
      },
      {
        kind: "gap",
        t: 60_000,
        channel: "system",
        durationMs: AUTO_CLOSE_SLEEP_MS + 1,
        reason: "mac-asleep",
      },
    ]);
  });

  it("writes a gap only for the channel a microphone-only call captures", async () => {
    const h = harness(session({}, "microphone"));
    await h.sleep(AUTO_CLOSE_SLEEP_MS + 1);
    expect(h.appended.map((event) => (event.kind === "gap" ? event.channel : null))).toEqual([
      "mic",
    ]);
  });

  it("keeps the part after a sleep of exactly 30 min", async () => {
    const h = harness(session());
    await h.sleep(AUTO_CLOSE_SLEEP_MS);
    expect(h.closed).toEqual([]);
    expect(h.appended).toEqual([]);
  });

  it("does nothing on wake when no call is running", async () => {
    const h = harness(null);
    await h.sleep(AUTO_CLOSE_SLEEP_MS * 4);
    expect(h.closed).toEqual([]);
    expect(h.appended).toEqual([]);
  });
});
