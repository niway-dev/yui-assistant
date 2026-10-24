import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { sessionRecorder } from "@renderer/features/recording/session-recorder";
import { SessionProvider } from "@renderer/features/session/session-context";
import { installFakeApi } from "@renderer/test/fake-api";
import { useSessionCapture } from "./use-session-capture";

/**
 * Capture belongs to the session window (spec "Data flow"): the hook that
 * owns it starts capture from the session's *own* settings, and pause/resume/
 * stop are the only other things that ever touch the engine. The engine is a
 * module singleton that outlives the component, so each test releases it.
 */
afterEach(() => {
  vi.restoreAllMocks();
  captureEngine.stop();
});

describe("useSessionCapture", () => {
  it("starts capture with the session's own settings and run id once a session is current", async () => {
    installFakeApi({
      currentSession: {
        sessionId: "s1",
        profileSlug: "p",
        settings: {
          audioMode: "microphone",
          captureDisplayId: "7",
          transcriptionMode: "local-parakeet",
          answers: {
            version: 1,
            tier: "BYOK",
            vendor: "GEMINI",
            modelId: "gemini-3.8-flash",
            localModelId: "qwen3.5-4b-instruct",
          },
        },
      },
      transcriptionState: { status: "ready", engineRunId: "run-1" },
    });
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);

    renderHook(() => useSessionCapture(), { wrapper: SessionProvider });

    await waitFor(() =>
      expect(start).toHaveBeenCalledWith({
        audioMode: "microphone",
        captureDisplayId: "7",
        session: { sessionId: "s1", engineRunId: "run-1" },
      }),
    );
  });

  it("finishes the call audio before the session closes, so History lists it complete", async () => {
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "p" },
      transcriptionState: { status: "ready", engineRunId: "run-1" },
    });
    const order: string[] = [];
    vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);
    vi.spyOn(captureEngine, "stop").mockImplementation(async () => {
      order.push("capture.stop");
    });
    const begin = vi.spyOn(sessionRecorder, "begin");
    const pause = vi.spyOn(sessionRecorder, "pause");
    vi.spyOn(sessionRecorder, "end").mockImplementation(async () => {
      order.push("recorder.end");
    });
    const close = window.api.session.close;
    vi.spyOn(window.api.session, "close").mockImplementation(async () => {
      order.push("session.close");
      return close();
    });

    const { result } = renderHook(() => useSessionCapture(), { wrapper: SessionProvider });
    await waitFor(() =>
      expect(begin).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "s1" })),
    );
    act(() => result.current.pause());
    expect(pause).toHaveBeenCalled();
    order.length = 0;

    await act(() => result.current.stop());
    expect(order.slice(0, 3)).toEqual(["capture.stop", "recorder.end", "session.close"]);
  });

  it("pause stops capture, resume restarts it, stop stops capture then closes the session", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "p" },
      transcriptionState: { status: "ready", engineRunId: "run-1" },
    });
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);
    const stop = vi.spyOn(captureEngine, "stop");

    const { result } = renderHook(() => useSessionCapture(), { wrapper: SessionProvider });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    act(() => result.current.pause());
    expect(stop).toHaveBeenCalledTimes(1);
    // Flushed: the words said just before Pause are submitted, not discarded.
    expect(stop).toHaveBeenLastCalledWith({ flush: true });
    expect(result.current.paused).toBe(true);

    await act(() => result.current.resume());
    expect(start).toHaveBeenCalledTimes(2);
    expect(result.current.paused).toBe(false);

    await act(() => result.current.stop());
    expect(stop).toHaveBeenCalledTimes(2);
    expect(state.currentSession).toBeNull();
  });

  /**
   * Stop used to discard the open segment and main's queue with it. Now the
   * flush is acknowledged first, and the close IPC — which drains — comes after.
   */
  it("Stop flushes capture and waits for it before the close IPC", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "p" },
      transcriptionState: { status: "ready", engineRunId: "run-1" },
    });
    vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);
    let releaseFlush!: () => void;
    const stop = vi.spyOn(captureEngine, "stop").mockImplementation(
      (options) =>
        new Promise<void>((resolve) => {
          if (options?.flush) releaseFlush = resolve;
          else resolve();
        }),
    );

    const { result } = renderHook(() => useSessionCapture(), { wrapper: SessionProvider });
    await waitFor(() => expect(result.current.paused).toBe(false));
    let stopping!: Promise<void>;
    act(() => {
      stopping = result.current.stop();
    });

    expect(stop).toHaveBeenLastCalledWith({ flush: true });
    expect(result.current.saving).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(state.currentSession).not.toBeNull(); // close waits for the flush

    await act(async () => {
      releaseFlush();
      await stopping;
    });
    expect(state.currentSession).toBeNull();
    expect(result.current.saving).toBe(false);
  });

  it("toggles the engine's mute and resets it when the session ends", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "p" },
      transcriptionState: { status: "ready", engineRunId: "run-1" },
    });
    vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);

    const { result } = renderHook(() => useSessionCapture(), { wrapper: SessionProvider });
    await waitFor(() => expect(result.current.paused).toBe(false));
    expect(result.current.micMuted).toBe(false);

    act(() => result.current.toggleMute());
    expect(result.current.micMuted).toBe(true);
    expect(captureEngine.getSnapshot().micMuted).toBe(true);

    // A Pause does not unmute: the person asked for quiet, not for the microphone back.
    act(() => result.current.pause());
    expect(result.current.micMuted).toBe(true);

    await act(async () => {
      state.emitSessionChanged(null);
      await flush();
    });
    expect(captureEngine.getSnapshot().micMuted).toBe(false);
    expect(result.current.micMuted).toBe(false);
  });

  it("does nothing without a session", async () => {
    installFakeApi();
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);

    renderHook(() => useSessionCapture(), { wrapper: SessionProvider });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(start).not.toHaveBeenCalled();
  });

  // `captureEngine.start()` returns early while a run is live, so a run this
  // window started for an earlier session would keep running bound to that
  // session and silently drop every segment. Restart it instead — the
  // behaviour moved here with capture itself (it used to live in
  // `SessionControls`).
  it("restarts a run the engine is already holding instead of leaving the session unbound", async () => {
    const order: string[] = [];
    const idle = captureEngine.getSnapshot();
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue({ ...idle, isRunning: true });
    vi.spyOn(captureEngine, "stop").mockImplementation(async () => {
      order.push("engine.stop");
    });
    const start = vi.spyOn(captureEngine, "start").mockImplementation(async () => {
      order.push("engine.start");
    });
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "p" },
      transcriptionState: { status: "ready", engineRunId: "run-1" },
    });

    renderHook(() => useSessionCapture(), { wrapper: SessionProvider });

    await waitFor(() => expect(order).toEqual(["engine.stop", "engine.start"]));
    expect(start).toHaveBeenCalledWith({
      audioMode: "both",
      captureDisplayId: null,
      session: { sessionId: "s1", engineRunId: "run-1" },
    });
  });

  /**
   * A start is not instantaneous: it round-trips to main for the engine run id
   * and then waits on the engine's own acquisition. Both windows below close
   * that gap — a start that went ahead anyway would leave the microphone and
   * system audio live against a session that is already closed, with nothing
   * left to stop it (the effect is keyed on the session id, which has already
   * changed).
   */
  function deferredEngineState(): { release: () => void } {
    let release: (() => void) | undefined;
    const state = window.api.transcription.getState();
    vi.spyOn(window.api.transcription, "getState").mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => void state.then(resolve);
        }),
    );
    return { release: () => release?.() };
  }

  /** Lets every pending microtask — including the continuation after an awaited IPC call — run. */
  const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  it("never starts capture when the session closes while the engine state is in flight", async () => {
    const state = installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "p" },
      transcriptionState: { status: "ready", engineRunId: "run-1" },
    });
    const engineState = deferredEngineState();
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);

    renderHook(() => useSessionCapture(), { wrapper: SessionProvider });
    await waitFor(() => expect(window.api.transcription.getState).toHaveBeenCalled());

    await act(async () => {
      state.emitSessionChanged(null);
      engineState.release();
      await flush();
    });

    expect(start).not.toHaveBeenCalled();
    expect(captureEngine.getSnapshot().isRunning).toBe(false);
  });

  it("never starts capture when a pause lands while the engine state is in flight", async () => {
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "p" },
      transcriptionState: { status: "ready", engineRunId: "run-1" },
    });
    const engineState = deferredEngineState();
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);

    const { result } = renderHook(() => useSessionCapture(), { wrapper: SessionProvider });
    await waitFor(() => expect(window.api.transcription.getState).toHaveBeenCalled());

    act(() => result.current.pause());
    await act(async () => {
      engineState.release();
      await flush();
    });

    expect(start).not.toHaveBeenCalled();
    expect(result.current.paused).toBe(true);
    expect(captureEngine.getSnapshot().isRunning).toBe(false);
  });

  it("releases the run when a pause lands while the engine is still acquiring", async () => {
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "p" },
      transcriptionState: { status: "ready", engineRunId: "run-1" },
    });
    let finishStart: (() => void) | undefined;
    const start = vi.spyOn(captureEngine, "start").mockImplementation(
      () =>
        new Promise((resolve) => {
          finishStart = () => resolve();
        }),
    );
    const stop = vi.spyOn(captureEngine, "stop");

    const { result } = renderHook(() => useSessionCapture(), { wrapper: SessionProvider });
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // The pause stops an engine that is still acquiring: the run was not this
    // call's to release yet, so the start in flight has to release it itself.
    act(() => result.current.pause());
    expect(stop).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishStart?.();
      await flush();
    });

    expect(stop).toHaveBeenCalledTimes(2);
    expect(result.current.paused).toBe(true);
  });

  // Spec §7, "Runtime missing / start failure": the session stays open and
  // capture keeps running with honest meters — no text arrives. Main assigns
  // the run id synchronously, so a null one here means the engine already
  // failed, not that it is still starting.
  it("still captures, unbound, when the engine has already failed", async () => {
    installFakeApi({
      currentSession: { sessionId: "s1", profileSlug: "p" },
      transcriptionState: {
        status: "error",
        engineRunId: null,
        detail: "whisper-cli not found — run the setup script",
      },
    });
    const start = vi.spyOn(captureEngine, "start").mockResolvedValue(undefined);

    renderHook(() => useSessionCapture(), { wrapper: SessionProvider });

    await waitFor(() =>
      expect(start).toHaveBeenCalledWith({
        audioMode: "both",
        captureDisplayId: null,
        session: null,
      }),
    );
  });
});
