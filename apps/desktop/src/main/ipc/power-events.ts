import { IPC_CHANNELS, type PowerEvent } from "@shared/types";
import { log } from "../observability/log";

export interface PowerMonitorLike {
  on(event: "suspend" | "resume", listener: () => void): unknown;
}

/**
 * Chromium refuses to create audio streams during suspend and for a moment
 * after resume (its macOS audio code), so the capture owner is told to
 * rebuild its inputs a second after the OS says the machine woke up.
 */
export const RESUME_SETTLE_MS = 1_000;

/**
 * Forwards sleep and wake to the capture owner (spec 2026-10-13 transcription
 * reliability §4.3): on `suspend` it closes the open audio while it still can;
 * on `resume` it rebuilds its inputs, because an `AudioContext` that slept
 * often stops rendering with no event at all.
 */
export function registerPowerEvents(options: {
  powerMonitor: PowerMonitorLike;
  broadcast: (channel: string, payload: unknown) => void;
  setTimer?: (fn: () => void, ms: number) => void;
}): void {
  const setTimer = options.setTimer ?? ((fn, ms) => void setTimeout(fn, ms));
  const send = (event: PowerEvent): void => {
    log("info", "transcription.power", { phase: event });
    options.broadcast(IPC_CHANNELS.transcriptionPowerEvent, event);
  };
  options.powerMonitor.on("suspend", () => send("suspend"));
  options.powerMonitor.on("resume", () => setTimer(() => send("resume"), RESUME_SETTLE_MS));
}
