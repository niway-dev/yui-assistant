import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { LiveThreadPanel } from "./live-thread-panel";

// `SessionControls` reaches the capture engine, which loads the PCM tap
// worklet by URL; there is no worklet scope under jsdom.
vi.mock("@renderer/features/capture/pcm-tap.worklet?worker&url", () => ({ default: "worklet.js" }));

/** Phase 9: manual screenshot capture is only enabled while a session is active — every test that clicks it seeds one. */
const ACTIVE_SESSION = { sessionId: "s1", profileSlug: "interview" };

describe("LiveThreadPanel", () => {
  it("clicking the capture button calls thread.captureScreenshot() and the resulting event appears in the thread", async () => {
    const user = userEvent.setup();
    installFakeApi({ currentSession: ACTIVE_SESSION });
    renderWithProviders(<LiveThreadPanel />);

    const button = await screen.findByRole("button", { name: "Capture screenshot" });
    await waitFor(() => expect(button).not.toBeDisabled());
    await user.click(button);

    await waitFor(() => expect(screen.getByRole("img")).toBeInTheDocument());
  });

  it("shows an error, and does not get stuck 'Capturing…', when no screen source is available", async () => {
    const user = userEvent.setup();
    installFakeApi({ currentSession: ACTIVE_SESSION, threadCaptureResult: null });
    renderWithProviders(<LiveThreadPanel />);

    const button = await screen.findByRole("button", { name: "Capture screenshot" });
    await waitFor(() => expect(button).not.toBeDisabled());
    await user.click(button);

    expect(await screen.findByText(/no screen source/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Capture screenshot" })).not.toBeDisabled();
  });

  it("the capture button is disabled while no session is active (Phase 9)", async () => {
    installFakeApi();
    renderWithProviders(<LiveThreadPanel />);

    expect(await screen.findByRole("button", { name: "Capture screenshot" })).toBeDisabled();
  });

  // Spec §7/§8: one status line reading the engine's real state. "Speech in
  // progress" is reported separately from the processing count — zero queued
  // segments never means every captured word is already saved.
  it("reads 'Preparing transcription…' while the engine is still starting", async () => {
    installFakeApi({ transcriptionState: { status: "preparing" } });
    renderWithProviders(<LiveThreadPanel />);

    await waitFor(() =>
      expect(screen.getByTestId("engine-status")).toHaveTextContent("Preparing transcription…"),
    );
  });

  it("reads 'Listening' once the engine is ready with nothing queued", async () => {
    installFakeApi({ transcriptionState: { status: "ready" } });
    renderWithProviders(<LiveThreadPanel />);

    await waitFor(() => expect(screen.getByTestId("engine-status")).toHaveTextContent("Listening"));
  });

  it("reads the processing count while segments are queued", async () => {
    installFakeApi({ transcriptionState: { status: "ready", queueDepth: 2 } });
    renderWithProviders(<LiveThreadPanel />);

    await waitFor(() =>
      expect(screen.getByTestId("engine-status")).toHaveTextContent("2 segments processing"),
    );
  });

  it("still shows 'Speech in progress' for open audio when nothing is queued", async () => {
    installFakeApi({
      transcriptionState: { status: "ready", queueDepth: 0, speakingChannels: ["mic"] },
    });
    renderWithProviders(<LiveThreadPanel />);

    await waitFor(() =>
      expect(screen.getByTestId("engine-status")).toHaveTextContent("Speech in progress"),
    );
  });

  it("shows the real cause when the engine is unavailable", async () => {
    installFakeApi({
      transcriptionState: {
        status: "error",
        detail: "whisper-cli not found — run the setup script",
      },
    });
    renderWithProviders(<LiveThreadPanel />);

    await waitFor(() =>
      expect(screen.getByTestId("engine-status")).toHaveTextContent(
        "Transcription unavailable: whisper-cli not found — run the setup script",
      ),
    );
  });

  it("a scroll-down navigation broadcast moves the thread's own scroll position", async () => {
    const events = Array.from({ length: 10 }, (_, i) => ({
      t: i,
      kind: "checklist" as const,
      itemId: `c${i}`,
      status: "open",
    }));
    const state = installFakeApi({ currentSession: ACTIVE_SESSION, threadEvents: events });
    renderWithProviders(<LiveThreadPanel />);

    const thread = await screen.findByTestId("thread-view");
    thread.scrollTop = 0;

    act(() => state.emitThreadNavigate("scroll-down"));

    await waitFor(() => expect(thread.scrollTop).toBeGreaterThan(0));
  });
});
