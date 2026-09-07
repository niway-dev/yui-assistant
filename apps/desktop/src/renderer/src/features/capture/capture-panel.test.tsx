import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureEngine } from "./capture-engine";
import { CapturePanel } from "./capture-panel";

// The engine loads the PCM tap worklet by URL; Vite emits a separate bundle
// for it in a real build, and there is no worklet scope under jsdom.
vi.mock("./pcm-tap.worklet?worker&url", () => ({ default: "worklet.js" }));

/**
 * jsdom implements neither `navigator.mediaDevices` nor the Web Audio API —
 * both real browser capabilities `capture-engine.ts` calls directly. Minimal,
 * deliberately dumb fakes stand in for them here, exactly the way this
 * codebase already mocks `electron` for main-process files that must call a
 * live API (`global-shortcuts.test.ts`, `permissions.test.ts`) — same
 * reasoning, applied to the renderer's own unavoidable browser dependency.
 */
function fakeTrack(): MediaStreamTrack {
  return { stop: vi.fn(), kind: "audio" } as unknown as MediaStreamTrack;
}

function fakeStream(): MediaStream {
  const tracks = [fakeTrack()];
  return {
    getTracks: () => tracks,
    getAudioTracks: () => tracks,
    getVideoTracks: () => [],
    removeTrack: vi.fn(),
  } as unknown as MediaStream;
}

class FakeAnalyserNode {
  fftSize = 1024;
  getFloatTimeDomainData(array: Float32Array): void {
    array.fill(0.6);
  }
  disconnect(): void {}
}

class FakeAudioContext {
  audioWorklet = { addModule: async (): Promise<void> => {} };
  createAnalyser(): AnalyserNode {
    return new FakeAnalyserNode() as unknown as AnalyserNode;
  }
  createMediaStreamSource(): MediaStreamAudioSourceNode {
    return { connect: vi.fn() } as unknown as MediaStreamAudioSourceNode;
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

class FakeAudioWorkletNode {
  port = { onmessage: null };
  disconnect(): void {}
}

describe("CapturePanel", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);
    vi.stubGlobal("navigator", {
      ...navigator,
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(fakeStream()) },
    });
  });

  // The capture pipeline is a module singleton now (spec §9) — it deliberately
  // outlives the component that started it, so each test must release it
  // rather than relying on unmount to do so.
  afterEach(() => captureEngine.stop());

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows both channels as Off before capture starts, even though permission is granted", async () => {
    installFakeApi();
    renderWithProviders(<CapturePanel />);

    expect(screen.getByText("MIC")).toBeInTheDocument();
    expect(screen.getByText("SYS")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText("Off")).toHaveLength(2));
  });

  it("shows Denied for a denied microphone once the real status is fetched — never Active, never Off", async () => {
    installFakeApi({ permissionStatus: { microphone: "denied", screen: "granted" } });
    renderWithProviders(<CapturePanel />);

    await waitFor(() => expect(screen.getByText("Denied")).toBeInTheDocument());
    // The microphone reads Denied; the still-granted screen/system channel
    // legitimately reads Off (not yet requested) — the two must stay
    // independent, never both collapsing to the same status.
    expect(screen.getByText("Off")).toBeInTheDocument();
  });

  it("re-checks permission status when the window regains focus, without requiring Start", async () => {
    const state = installFakeApi({ permissionStatus: { microphone: "granted", screen: "denied" } });
    renderWithProviders(<CapturePanel />);

    await waitFor(() => expect(screen.getByText("Denied")).toBeInTheDocument());

    // The user left the app (e.g. to grant Screen Recording in System
    // Settings) and came back — nothing inside this window triggered that
    // change, so only a fresh check on refocus can pick it up.
    state.permissionStatus = { ...state.permissionStatus, screen: "granted" };
    fireEvent(window, new Event("focus"));

    await waitFor(() => expect(screen.queryByText("Denied")).not.toBeInTheDocument());
    expect(screen.getAllByText("Off")).toHaveLength(2);
  });

  it("shows Unavailable for system audio when this platform has no implementation", async () => {
    installFakeApi({ systemAudioStrategy: "unavailable" });
    renderWithProviders(<CapturePanel />);

    await waitFor(() => expect(screen.getByText("Unavailable")).toBeInTheDocument());
  });

  it("starting capture acquires both channels and moves both meters with real (fake) captured audio", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    installFakeApi();
    renderWithProviders(<CapturePanel />);

    await user.click(screen.getByText("Start capture"));
    await waitFor(() => expect(screen.getByText("Stop capture")).toBeInTheDocument());

    // No meter reads "Off" once real capture is running for a channel the
    // audio mode wants.
    expect(screen.queryByText("Off")).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });

    const meters = screen.getAllByRole("meter");
    expect(meters).toHaveLength(2);
    for (const meter of meters) {
      expect(Number(meter.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
    }
  });

  it("stopping capture releases the tracks and both meters read Off again", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    installFakeApi();
    renderWithProviders(<CapturePanel />);

    await user.click(screen.getByText("Start capture"));
    await waitFor(() => expect(screen.getByText("Stop capture")).toBeInTheDocument());

    await user.click(screen.getByText("Stop capture"));

    expect(screen.getByText("Start capture")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText("Off")).toHaveLength(2));
  });

  it("a microphone-only audio mode leaves the system channel Off (not requested) even while running", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    installFakeApi({ settings: { audioMode: "microphone" } });
    renderWithProviders(<CapturePanel />, {
      locale: "en",
      theme: "system",
      shortcuts: {
        moveOverlayUp: "Alt+Up",
        moveOverlayDown: "Alt+Down",
        moveOverlayLeft: "Alt+Left",
        moveOverlayRight: "Alt+Right",
        toggleVisibility: "CommandOrControl+\\",
        toggleClickThrough: "CommandOrControl+M",
        captureScreenshot: "CommandOrControl+Return",
        previousAnswer: "CommandOrControl+[",
        nextAnswer: "CommandOrControl+]",
        scrollThreadUp: "CommandOrControl+Shift+Up",
        scrollThreadDown: "CommandOrControl+Shift+Down",
        togglePanel: "CommandOrControl+\\",
        showBaseApp: "CommandOrControl+Shift+H",
      },
      audioMode: "microphone",
      captureDisplayId: null,
      hasCompletedOnboarding: true,
      transcriptionMode: "local-whisper",
      reasoningMode: "gemini",
    });

    await user.click(screen.getByText("Start capture"));
    await waitFor(() => expect(screen.getByText("Stop capture")).toBeInTheDocument());

    // System was never requested by the "microphone" mode — it must still
    // read Off, distinctly different from the mic channel which is active.
    await waitFor(() => expect(screen.getByText("Off")).toBeInTheDocument());
  });

  it("a NotAllowedError from the real attempt marks that channel Denied — the attempt is the truth, not the pre-check", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    // The OS pre-check says granted for both — exactly the case where the
    // status card and the capture panel used to disagree.
    installFakeApi({ permissionStatus: { microphone: "granted", screen: "granted" } });
    const mic = fakeStream();
    vi.stubGlobal("navigator", {
      ...navigator,
      mediaDevices: {
        getUserMedia: vi
          .fn()
          .mockImplementation((constraints: MediaStreamConstraints) =>
            constraints.video
              ? Promise.reject(new DOMException("Permission denied by system", "NotAllowedError"))
              : Promise.resolve(mic),
          ),
      },
    });
    renderWithProviders(<CapturePanel />);

    await user.click(screen.getByText("Start capture"));

    await waitFor(() =>
      expect(screen.getByText(/System audio: Permission denied by system/)).toBeInTheDocument(),
    );
    // System reads Denied (from the real refusal), mic is genuinely active.
    expect(screen.getByText("Denied")).toBeInTheDocument();
    expect(document.querySelectorAll('[data-state="active"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-state="denied"]')).toHaveLength(1);
  });

  it("when every wanted channel fails, the panel goes back to Start (a retry) instead of claiming to run", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    installFakeApi();
    vi.stubGlobal("navigator", {
      ...navigator,
      mediaDevices: {
        getUserMedia: vi
          .fn()
          .mockRejectedValue(new DOMException("Permission denied by system", "NotAllowedError")),
      },
    });
    renderWithProviders(<CapturePanel />);

    await user.click(screen.getByText("Start capture"));

    await waitFor(() =>
      expect(screen.getByText(/System audio: Permission denied by system/)).toBeInTheDocument(),
    );
    expect(screen.getByText(/Microphone: Permission denied by system/)).toBeInTheDocument();
    // Nothing is being captured, so "Stop capture" would be a lie; Start is
    // the retry.
    expect(screen.getByText("Start capture")).toBeInTheDocument();
    expect(screen.queryByText("Stop capture")).not.toBeInTheDocument();
    expect(screen.getAllByText("Denied")).toHaveLength(2);
  });

  it("a denial learned from one attempt is re-tested, not remembered, on the next Start", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    installFakeApi();
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new DOMException("Permission denied by system", "NotAllowedError"))
      .mockRejectedValueOnce(new DOMException("Permission denied by system", "NotAllowedError"))
      .mockResolvedValue(fakeStream());
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
    renderWithProviders(<CapturePanel />);

    await user.click(screen.getByText("Start capture"));
    await waitFor(() => expect(screen.getAllByText("Denied")).toHaveLength(2));

    // The user fixed it in System Settings; Start again must re-try for real.
    await user.click(screen.getByText("Start capture"));
    await waitFor(() => expect(screen.getByText("Stop capture")).toBeInTheDocument());
    expect(screen.queryByText("Denied")).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-state="active"]')).toHaveLength(2);
  });

  // Spec §8: the card keeps its standalone Start/Stop for testing meters
  // without a session, but while a session is active it can neither stop that
  // session's capture nor start a second one.
  it("while a session is active the card is managed by it, with no standalone Start/Stop", async () => {
    installFakeApi({ currentSession: { sessionId: "s1", profileSlug: "interview" } });
    renderWithProviders(<CapturePanel />);

    expect(await screen.findByText("Managed by the session")).toBeInTheDocument();
    expect(screen.queryByText("Start capture")).not.toBeInTheDocument();
    expect(screen.queryByText("Stop capture")).not.toBeInTheDocument();
  });

  it("surfaces a real acquisition error per channel without crashing or falsely showing either channel as active", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    installFakeApi();
    vi.stubGlobal("navigator", {
      ...navigator,
      mediaDevices: {
        getUserMedia: vi.fn().mockRejectedValue(new Error("Permission denied by the OS")),
      },
    });
    renderWithProviders(<CapturePanel />);

    await user.click(screen.getByText("Start capture"));

    await waitFor(() =>
      expect(screen.getByText(/Microphone: Permission denied by the OS/)).toBeInTheDocument(),
    );
    expect(screen.getByText(/System audio: Permission denied by the OS/)).toBeInTheDocument();
    // A failed attempt must never leave a channel reading "active".
    expect(document.querySelectorAll('[data-state="active"]')).toHaveLength(0);
  });
});
