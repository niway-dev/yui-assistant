import { describe, expect, it, vi } from "vitest";
import { IPC_CHANNELS } from "@shared/types";
import { registerPowerEvents, RESUME_SETTLE_MS } from "./power-events";

describe("registerPowerEvents", () => {
  it("tells the capture owner about sleep at once, and about wake a second later", () => {
    const handlers: Record<string, () => void> = {};
    const broadcast = vi.fn();
    const timers: Array<{ fn: () => void; ms: number }> = [];
    registerPowerEvents({
      powerMonitor: { on: (event, listener) => (handlers[event] = listener) },
      broadcast,
      setTimer: (fn, ms) => timers.push({ fn, ms }),
    });

    handlers["suspend"]!();
    expect(broadcast).toHaveBeenLastCalledWith(IPC_CHANNELS.transcriptionPowerEvent, "suspend");

    handlers["resume"]!();
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(timers[0]!.ms).toBe(RESUME_SETTLE_MS);
    timers[0]!.fn();
    expect(broadcast).toHaveBeenLastCalledWith(IPC_CHANNELS.transcriptionPowerEvent, "resume");
  });
});
