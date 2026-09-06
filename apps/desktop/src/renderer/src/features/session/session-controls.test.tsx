import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { SessionControls } from "./session-controls";

// The engine loads the PCM tap worklet by URL; Vite emits a separate bundle
// for it in a real build, and there is no worklet scope under jsdom.
vi.mock("@renderer/features/capture/pcm-tap.worklet?worker&url", () => ({ default: "worklet.js" }));

describe("SessionControls (docs/execution-plan.md Phase 9's own explicit session trigger)", () => {
  // The engine is a module singleton that deliberately outlives the component
  // (spec §9): restore the real methods first, then release whatever a test
  // left it holding — Start now drives it for real when it is not stubbed.
  afterEach(() => {
    vi.restoreAllMocks();
    captureEngine.stop();
  });

  it("shows Start session with a profile picker when no session is active", async () => {
    installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<SessionControls />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "Start session" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close session" })).not.toBeInTheDocument();
  });

  it("starting a session calls window.api.session.start with the selected profile, and switches to the Close view", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ profiles: [{ name: "Interview" }] });
    renderWithProviders(<SessionControls />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Start session" }));

    await waitFor(() => expect(state.sessionStartCalls).toEqual(["interview"]));
    expect(await screen.findByRole("button", { name: "Close session" })).toBeInTheDocument();
    expect(screen.getByTestId("session-active-label")).toHaveTextContent("interview");
  });

  it("closing a session calls window.api.session.close and returns to the Start view — instantly, without waiting on the digest", async () => {
    const user = userEvent.setup();
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      profiles: [{ name: "Interview" }],
    });
    renderWithProviders(<SessionControls />);

    const closeButton = await screen.findByRole("button", { name: "Close session" });
    await user.click(closeButton);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Start session" })).toBeInTheDocument(),
    );
  });

  it("shows a 'summarizing' status once the digest starts", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      profiles: [{ name: "Interview" }],
    });
    renderWithProviders(<SessionControls />);
    await screen.findByRole("button", { name: "Close session" });

    act(() => state.emitDigestStarted("s1"));

    expect(await screen.findByTestId("digest-status")).toHaveTextContent(/summariz/i);
  });

  it("closing eventually shows the digest as saved, once it lands (detached, but real)", async () => {
    const user = userEvent.setup();
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      profiles: [{ name: "Interview" }],
      digestOutcome: { kind: "complete", summary: "x" },
    });
    renderWithProviders(<SessionControls />);

    await user.click(await screen.findByRole("button", { name: "Close session" }));

    await waitFor(() => expect(screen.getByTestId("digest-status")).toHaveTextContent(/saved/i));
  });

  it("shows a refusal message when the digest is refused (the confidential gate, same as Ask)", async () => {
    const user = userEvent.setup();
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "secret" },
      profiles: [{ name: "Secret", confidential: true }],
      digestOutcome: { kind: "refused", reason: "This profile is marked confidential..." },
    });
    renderWithProviders(<SessionControls />);

    await user.click(await screen.findByRole("button", { name: "Close session" }));

    await waitFor(() =>
      expect(screen.getByTestId("digest-status")).toHaveTextContent(/confidential/i),
    );
  });

  it("starting a session also starts capture, with the session id and the engine run id main assigned", async () => {
    const user = userEvent.setup();
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);
    installFakeApi({
      profiles: [{ name: "Interview" }],
      transcriptionState: { status: "preparing", engineRunId: "run-1" },
    });
    renderWithProviders(<SessionControls />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Start session" }));

    await waitFor(() =>
      expect(start).toHaveBeenCalledWith({
        audioMode: "both",
        captureDisplayId: null,
        session: { sessionId: "fake-session-1", engineRunId: "run-1" },
      }),
    );
  });

  // `captureEngine.start()` returns early while a run is live, so a standalone
  // run started from the Capture card would keep running with `session: null`
  // and silently drop every segment — while the card reads "Managed by the
  // session" and the header reads "Listening". Restart it instead.
  it("restarts a standalone capture run for the session instead of leaving it unbound", async () => {
    const user = userEvent.setup();
    const order: string[] = [];
    const idle = captureEngine.getSnapshot();
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue({ ...idle, isRunning: true });
    vi.spyOn(captureEngine, "stop").mockImplementation(() => {
      order.push("engine.stop");
    });
    const start = vi.spyOn(captureEngine, "start").mockImplementation(async () => {
      order.push("engine.start");
    });
    installFakeApi({
      profiles: [{ name: "Interview" }],
      transcriptionState: { status: "preparing", engineRunId: "run-1" },
    });
    renderWithProviders(<SessionControls />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Start session" }));

    await waitFor(() => expect(order).toEqual(["engine.stop", "engine.start"]));
    expect(start).toHaveBeenCalledWith({
      audioMode: "both",
      captureDisplayId: null,
      session: { sessionId: "fake-session-1", engineRunId: "run-1" },
    });
  });

  // Spec §7, "Runtime missing / start failure": the session stays open and
  // capture keeps running with honest meters — no text arrives. The engine's
  // start is synchronous in main, so a null run id here means it already
  // failed, not that it is still starting.
  it("still captures, unbound, when the engine has already failed", async () => {
    const user = userEvent.setup();
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);
    installFakeApi({
      profiles: [{ name: "Interview" }],
      transcriptionState: {
        status: "error",
        engineRunId: null,
        detail: "whisper-cli not found — run the setup script",
      },
    });
    renderWithProviders(<SessionControls />);

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Interview" })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Start session" }));

    await waitFor(() =>
      expect(start).toHaveBeenCalledWith({
        audioMode: "both",
        captureDisplayId: null,
        session: null,
      }),
    );
    expect(await screen.findByRole("button", { name: "Close session" })).toBeInTheDocument();
  });

  it("closing a session stops capture first — before the close IPC is even called", async () => {
    const user = userEvent.setup();
    const order: string[] = [];
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      profiles: [{ name: "Interview" }],
    });
    vi.spyOn(captureEngine, "stop").mockImplementation(() => {
      order.push("engine.stop");
    });
    const close = window.api.session.close;
    vi.spyOn(window.api.session, "close").mockImplementation(async () => {
      order.push("session.close");
      return close();
    });
    renderWithProviders(<SessionControls />);

    await user.click(await screen.findByRole("button", { name: "Close session" }));

    await waitFor(() => expect(order).toEqual(["engine.stop", "session.close"]));
  });

  it("Close shows how much transcription is still processing, and that closing discards it", async () => {
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      profiles: [{ name: "Interview" }],
      transcriptionState: { status: "ready", queueDepth: 2, inFlight: true },
    });
    renderWithProviders(<SessionControls />);

    expect(
      await screen.findByRole("button", { name: "Close session (3 processing)" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Unfinished transcription will be discarded.")).toBeInTheDocument();
  });

  it("Start session stays disabled until a profile exists", async () => {
    installFakeApi({ profiles: [] });
    renderWithProviders(<SessionControls />);

    expect(await screen.findByRole("button", { name: "Start session" })).toBeDisabled();
  });
});
