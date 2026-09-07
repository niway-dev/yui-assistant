import { useCallback, useEffect, useRef, useState } from "react";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { useSession } from "@renderer/features/session/session-context";
import type { CurrentSession } from "@shared/types";

export interface SessionCapture {
  /** Capture is deliberately stopped while the session stays open — the person asked for quiet, not for the session to end. */
  paused: boolean;
  pause(): void;
  resume(): Promise<void>;
  /** Stops capture and then closes the session — the session surface's own Close. */
  stop(): Promise<void>;
}

/**
 * Owns capture for the session window (spec "Data flow"): starts it when a
 * session is current, using that session's own settings.
 *
 * This is the whole reason capture moved off `SessionControls`. The base app
 * is hidden while a session runs, and a hidden window is a poor owner for a
 * live microphone: the engine must live in the window that is actually up
 * during the call. Exactly one component mounts this hook (`SessionSurface`,
 * rendered only on the session surface), so there is still exactly one
 * capture owner in the app.
 */
export function useSessionCapture(): SessionCapture {
  const { currentSession, close } = useSession();
  const sessionId = currentSession?.sessionId ?? null;
  const [paused, setPaused] = useState(false);

  // Read, never depended on. `pause`/`resume`/`stop` drive the engine
  // themselves, so making `paused` an effect dependency would start a second
  // run the moment a resume flipped it — the ref keeps the effect keyed on
  // the session alone.
  const pausedRef = useRef(false);
  // Same reason, for the session itself: `startCapture` must stay stable
  // across the settings object's identity, and the effect below is what
  // decides when it runs.
  const sessionRef = useRef<CurrentSession | null>(currentSession);
  sessionRef.current = currentSession;
  // Whether the run the engine is holding is *this hook's* run. The base app's
  // Capture card can start a standalone one, and a session window that stopped
  // whatever it happened to find running would kill someone else's capture the
  // moment it opened.
  const ownsRunRef = useRef(false);

  const startCapture = useCallback(async (): Promise<void> => {
    const session = sessionRef.current;
    if (!session) return;
    // Main assigns the run id synchronously, so a null one here means the
    // engine already failed (runtime missing, spawn failure) — spec §7's
    // "Runtime missing" row: the session stays open and capture keeps
    // running with honest meters, it simply submits nothing.
    const engineState = await window.api.transcription.getState();
    // A standalone run (the base app's Capture card) already owns the engine,
    // and `start()` returns early while one is live — it would go on running
    // with `session: null`, dropping every segment. Restart it: a fresh run
    // also means fresh VAD state and sequences for this session.
    const snapshot = captureEngine.getSnapshot();
    if (snapshot.isRunning || snapshot.isStarting) captureEngine.stop();

    ownsRunRef.current = true;
    await captureEngine.start({
      audioMode: session.settings.audioMode,
      captureDisplayId: session.settings.captureDisplayId,
      session: engineState.engineRunId
        ? { sessionId: session.sessionId, engineRunId: engineState.engineRunId }
        : null,
    });
  }, []);

  useEffect(() => {
    if (!sessionId) {
      // The session ended — from here, from the base app, or from anywhere
      // else — so the capture it owned ends with it. Only ours: a standalone
      // run from the base app's Capture card is not this window's to stop,
      // and `stop()` below has already released our own.
      pausedRef.current = false;
      setPaused(false);
      if (ownsRunRef.current) {
        ownsRunRef.current = false;
        captureEngine.stop();
      }
      return;
    }
    if (pausedRef.current) return;
    void startCapture();
  }, [sessionId, startCapture]);

  const pause = useCallback((): void => {
    pausedRef.current = true;
    setPaused(true);
    ownsRunRef.current = false;
    captureEngine.stop();
  }, []);

  const resume = useCallback(async (): Promise<void> => {
    pausedRef.current = false;
    setPaused(false);
    await startCapture();
  }, [startCapture]);

  const stop = useCallback(async (): Promise<void> => {
    pausedRef.current = false;
    setPaused(false);
    // Before the close IPC, never after: main invalidates the engine run as
    // part of closing, and audio submitted against an invalidated run is
    // audio that lands in a session that is already closed (spec §7).
    ownsRunRef.current = false;
    captureEngine.stop();
    await close();
  }, [close]);

  return { paused, pause, resume, stop };
}
