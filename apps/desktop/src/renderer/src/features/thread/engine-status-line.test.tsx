import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TranscriptionEngineState } from "@shared/types";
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
async function renderStatus(engine: Partial<TranscriptionEngineState>): Promise<HTMLElement> {
  installFakeApi({ transcriptionState: engine });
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

  it("shows the real cause when the engine is unavailable, never a generic failure", async () => {
    const line = await renderStatus({
      status: "error",
      detail: "whisper-cli not found — run the setup script",
    });

    expect(line).toHaveTextContent(
      "Transcription unavailable: whisper-cli not found — run the setup script",
    );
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
