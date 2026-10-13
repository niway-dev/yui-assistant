import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { STOPPED_HEALTH } from "@invisible-assistant/overlay-core/transcription-health";
import type { TranscriptionEngineState, TranscriptionHealth } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { EngineStatusLine } from "./engine-status-line";
import { ThreadTestProviders } from "./test-thread-render";

/**
 * The one status line spec §8 asks for, tested where it lives.
 *
 * Its two facts — what the engine is doing with the work it accepted, and
 * whether a channel still has open audio — are deliberately *joined* rather
 * than collapsed (spec §7's "what closing loses"), so the joined case is as
 * much the point here as each branch on its own. This component used to be a
 * private function inside the old shell's live thread and was covered by that
 * panel's tests; it is its own module now, so it gets its own file.
 */
function health(over: Partial<TranscriptionHealth>): TranscriptionHealth {
  return { ...STOPPED_HEALTH, channels: { mic: "live", system: "live" }, ...over };
}

/** Engine states with no explicit health get the one main would derive for them. */
const HEALTH_FOR_STATUS: Record<TranscriptionEngineState["status"], TranscriptionHealth> = {
  stopped: STOPPED_HEALTH,
  preparing: health({ state: "starting" }),
  ready: health({ state: "live" }),
  error: health({ state: "down", reason: "engine-crashed" }),
};

async function renderStatus(engine: Partial<TranscriptionEngineState>): Promise<HTMLElement> {
  installFakeApi({
    transcriptionState: { health: HEALTH_FOR_STATUS[engine.status ?? "stopped"], ...engine },
  });
  render(
    <ThreadTestProviders>
      <EngineStatusLine />
    </ThreadTestProviders>,
  );
  // `useTranscriptionState` seeds from `getState()` on mount, so every
  // assertion below waits for main's answer rather than the "stopped" default
  // the hook renders for one frame.
  const line = screen.getByTestId("engine-status");
  await waitFor(() => expect(line).toHaveAttribute("data-status", engine.status ?? "stopped"));
  return line;
}

describe("EngineStatusLine", () => {
  it("reads 'Preparing transcription…' while the engine is still starting", async () => {
    const line = await renderStatus({ status: "preparing" });

    expect(line).toHaveTextContent("Preparing transcription…");
  });

  it("reads 'Listening' once the engine is ready with nothing queued", async () => {
    const line = await renderStatus({ status: "ready" });

    expect(line).toHaveTextContent("Listening");
  });

  it("counts the in-flight segment alongside the queue as the work still to come", async () => {
    const line = await renderStatus({ status: "ready", queueDepth: 2, inFlight: true });

    expect(line).toHaveTextContent("3 segments processing");
    expect(line).not.toHaveTextContent("Listening");
  });

  /**
   * The label comes from the health reason, never from `detail`: that is the
   * engine's raw message, kept for the log (ADR-0027), and it once read
   * "whisper-server exited unexpectedly" for an engine that is not Whisper.
   */
  it("shows why transcription is down in plain words, from the reason key and never from detail", async () => {
    const line = await renderStatus({
      status: "error",
      detail: "whisper-server exited unexpectedly with code 1",
      health: health({ state: "down", reason: "engine-crashed", action: "retry-engine" }),
    });

    expect(line).toHaveTextContent("The transcription engine stopped");
    expect(line).not.toHaveTextContent("whisper");
  });

  it("says what was lost while the engine is still ready", async () => {
    const line = await renderStatus({
      status: "ready",
      health: health({
        state: "degraded",
        reason: "falling-behind",
        lost: { segments: 1, ms: 12_000, lastAt: 1 },
      }),
    });

    expect(line).toHaveTextContent("Listening · missed 12 s of audio (transcription fell behind)");
  });

  it("names a disconnected microphone", async () => {
    const line = await renderStatus({
      status: "ready",
      health: health({
        state: "degraded",
        reason: "input-lost",
        channels: { mic: "lost", system: "live" },
      }),
    });

    expect(line).toHaveTextContent("Listening · Microphone disconnected");
  });

  it("reads 'Restarting the engine…' while a later generation prepares", async () => {
    const line = await renderStatus({
      status: "preparing",
      health: health({ state: "recovering", reason: "engine-crashed" }),
    });

    expect(line).toHaveTextContent("Restarting the engine…");
  });

  it("reads 'Paused' while capture is paused", async () => {
    const line = await renderStatus({ status: "ready", health: health({ state: "paused" }) });

    expect(line).toHaveTextContent("Paused");
  });

  it("reads 'Transcription off' when no engine is running", async () => {
    const line = await renderStatus({ status: "stopped" });

    expect(line).toHaveTextContent("Transcription off");
  });

  // The case the two facts exist separately for: an empty queue is never a
  // claim that every captured word is already saved, so open audio still says
  // so at a processing count of zero.
  it("joins open audio onto the processing state instead of collapsing them", async () => {
    const line = await renderStatus({
      status: "ready",
      queueDepth: 0,
      inFlight: false,
      speakingChannels: ["mic"],
    });

    expect(line).toHaveTextContent("Listening · Speech in progress");
  });
});
