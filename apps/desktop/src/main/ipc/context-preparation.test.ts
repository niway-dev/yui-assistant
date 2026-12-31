import { describe, expect, it, vi } from "vitest";
import { STOPPED_HEALTH } from "@invisible-assistant/overlay-core/transcription-health";
import type { FlushComplete, TranscriptionHealth } from "@shared/types";
import type { TranscriptionService } from "../transcription/transcription-service";
import { buildContextPreparation } from "./context-preparation";
import type { TranscriptionIpc } from "./transcription.ipc";

function health(over: Partial<TranscriptionHealth>): TranscriptionHealth {
  return { ...STOPPED_HEALTH, channels: { mic: "live", system: "live" }, ...over };
}

function harness(options: {
  sessionId?: string | null;
  runId?: string | null;
  health: TranscriptionHealth;
  reply?: FlushComplete | null;
}) {
  const requestFlush = vi.fn();
  const waitForSettled = vi.fn(async () => ({ settled: true, pending: 0, cancelled: false }));
  const ipc: TranscriptionIpc = {
    requestFlush,
    awaitFlushComplete: async (requestId) =>
      options.reply === undefined
        ? {
            requestId,
            sessionId: "s1",
            engineRunId: "run",
            lastSequenceByChannel: { mic: 3, system: null },
          }
        : options.reply,
    broadcastState: () => {},
    broadcastCaption: () => {},
  };
  const service = {
    currentRunId: () => (options.runId === undefined ? "run" : options.runId),
    getState: () => ({ health: options.health }),
    waitForSettled,
    outstandingBarrier: () => ({ mic: 7, system: null }),
  } as unknown as TranscriptionService;
  const prep = buildContextPreparation(
    {
      ipc,
      service,
      getCurrentSessionId: () => (options.sessionId === undefined ? "s1" : options.sessionId),
    },
    new Map(),
  )!;
  return { prep, requestFlush, waitForSettled };
}

const signal = new AbortController().signal;

describe("buildContextPreparation — the health snapshot an Ask is told (spec §4.5)", () => {
  /**
   * The bug: a dead run answered `pending: 0` — "complete by definition" —
   * and the Ask read a transcript that had stopped minutes earlier as whole.
   */
  it("never reports a session with no run as a bare complete transcript", async () => {
    const down = health({ state: "down", reason: "engine-crashed", since: 5, lastSpeechAt: 4 });
    const { prep, requestFlush } = harness({ runId: null, health: down });

    const result = await prep.prepare(null, signal);

    expect(result).toMatchObject({ pending: 0, health: { state: "down", since: 5 } });
    expect(result.reason).not.toBeNull();
    expect(requestFlush).not.toHaveBeenCalled();
  });

  it("hands back the health snapshot taken after the barrier on a live run", async () => {
    const { prep, requestFlush, waitForSettled } = harness({ health: health({ state: "live" }) });

    const result = await prep.prepare(null, signal);

    expect(requestFlush).toHaveBeenCalledTimes(1);
    expect(waitForSettled).toHaveBeenCalledWith(
      { mic: 3, system: null },
      expect.any(Number),
      signal,
    );
    expect(result).toEqual({ pending: 0, reason: null, health: health({ state: "live" }) });
  });

  /**
   * A dead or paused capture cannot answer a flush request, so asking would
   * only burn the whole preparation limit. The audio already accepted is
   * still waited for.
   */
  it("skips the flush request when no input is live, and still waits for accepted audio", async () => {
    const { prep, requestFlush, waitForSettled } = harness({
      health: health({ state: "paused", channels: { mic: "off", system: "off" } }),
    });

    const result = await prep.prepare(null, signal);

    expect(requestFlush).not.toHaveBeenCalled();
    expect(waitForSettled).toHaveBeenCalledWith(
      { mic: 7, system: null },
      expect.any(Number),
      signal,
    );
    expect(result.health?.state).toBe("paused");
  });

  it("does not flush a run that is down — kept for Retry, but transcribing nothing", async () => {
    const { prep, requestFlush } = harness({
      health: health({ state: "down", reason: "crash-loop" }),
    });
    const result = await prep.prepare(null, signal);
    expect(requestFlush).not.toHaveBeenCalled();
    expect(result.health.state).toBe("down");
  });

  it("skips the flush when every reported input is lost", async () => {
    const { prep, requestFlush } = harness({
      health: health({ state: "recovering", channels: { mic: "lost", system: "off" } }),
    });
    await prep.prepare(null, signal);
    expect(requestFlush).not.toHaveBeenCalled();
  });

  it("still asks a capture that has not reported yet", async () => {
    const { prep, requestFlush } = harness({
      health: health({ state: "starting", channels: { mic: "off", system: "off" } }),
    });
    await prep.prepare(null, signal);
    expect(requestFlush).toHaveBeenCalledTimes(1);
  });
});
