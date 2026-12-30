import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSettingsStore } from "@renderer/app/settings-store";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { sessionRecorder } from "@renderer/features/recording/session-recorder";
import { useSession } from "@renderer/features/session/session-context";
import type { CurrentSession } from "@shared/types";

export interface SessionCapture {
  /** Capture is deliberately stopped while the session stays open — the person asked for quiet, not for the session to end. */
  paused: boolean;
  pause(): void;
  resume(): Promise<void>;
  /** Stops capture and then closes the session — the session surface's own Close. */
  stop(): Promise<void>;
  /**
   * The microphone is muted from the rail (the engine's own flag): its stream
   * stays open, nothing said reaches the transcript. Survives Pause/Resume;
   * reset when the session ends so the next session never starts muted.
   */
  micMuted: boolean;
  toggleMute(): void;
  /**
   * True from Stop until the session has closed: capture has flushed and main
   * is transcribing the last words (bounded at 3 s) before it closes.
   */
  saving: boolean;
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
  const [saving, setSaving] = useState(false);
  // Read from the engine, not duplicated here: the engine applies the mute to
  // every microphone rig it builds (a switch, a Resume), so it is the one
  // place the fact can live without the two drifting.
  const micMuted = useSyncExternalStore(
    captureEngine.subscribe,
    () => captureEngine.getSnapshot().micMuted,
    () => captureEngine.getSnapshot().micMuted,
  );

  // The global setting, followed live: Settings is another window, and main's
  // broadcast reaches this one's store in the middle of a call.
  const liveCaptions = useSettingsStore((state) => state.settings?.liveCaptions ?? false);
  useEffect(() => captureEngine.setLiveCaptions(liveCaptions), [liveCaptions]);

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
  // Whether the engine is holding a run this hook started. It is `false` on
  // mount — before `SessionProvider` has resolved the current session, the
  // effect below runs once with no session, and it must not stop an engine it
  // never started.
  const ownsRunRef = useRef(false);

  /**
   * Whether the start issued for `session` should still go ahead. Checked
   * after every await in `startCapture`: a session can close, or a pause can
   * land, while an IPC round trip or the engine's own acquisition is in
   * flight, and a start that went ahead anyway would leave the microphone and
   * system audio live against a session that is already closed — with nothing
   * left to stop it, since the effect below is keyed on the session id that
   * has already changed.
   *
   * The session comes from main, not from `sessionRef`: `session:changed`
   * lands in React state, which this closure only sees after a re-render, and
   * an awaited IPC call's continuation runs before that render. `paused` is
   * this window's own state, so the ref is authoritative for it.
   */
  const stillWanted = useCallback(async (session: CurrentSession): Promise<boolean> => {
    if (pausedRef.current) return false;
    const current = await window.api.session.getCurrent();
    return !pausedRef.current && current?.sessionId === session.sessionId;
  }, []);

  const startCapture = useCallback(async (): Promise<void> => {
    const session = sessionRef.current;
    if (!session) return;
    // Main assigns the run id synchronously, so a null one here means the
    // engine already failed (runtime missing, spawn failure) — spec §7's
    // "Runtime missing" row: the session stays open and capture keeps
    // running with honest meters, it simply submits nothing.
    const engineState = await window.api.transcription.getState();
    if (!(await stillWanted(session))) return;

    // `start()` returns early while a run is live, so a run this window
    // started earlier (a previous session's) would keep running bound to that
    // old session, dropping every segment. Restart it: a fresh run also means
    // fresh VAD state and sequences for this session.
    const snapshot = captureEngine.getSnapshot();
    if (snapshot.isRunning || snapshot.isStarting) void captureEngine.stop();

    // The call recorder (only when this session saves audio) is listening
    // before the engine delivers its first frame; on a Resume it closes the
    // paused gap. It never blocks capture: a recorder that cannot start
    // leaves the session running without saving audio.
    await sessionRecorder.begin(session);
    sessionRecorder.resume();

    ownsRunRef.current = true;
    await captureEngine.start({
      audioMode: session.settings.audioMode,
      captureDisplayId: session.settings.captureDisplayId,
      session: engineState.engineRunId
        ? { sessionId: session.sessionId, engineRunId: engineState.engineRunId }
        : null,
    });

    // Acquiring the streams takes real time, and the session can end inside
    // it — whoever asked for the stop (the effect below, or `pause`) saw an
    // engine that was not yet ours, so releasing it is this call's job.
    if (!(await stillWanted(session))) {
      ownsRunRef.current = false;
      void captureEngine.stop();
    }
  }, [stillWanted]);

  useEffect(() => {
    if (!sessionId) {
      // The session ended — from here, from the base app, or from anywhere
      // else — so the capture it owned ends with it. Guarded on ownership
      // because this branch also runs on mount, before `SessionProvider` has
      // resolved the current session, and because `stop()` below has already
      // released the run itself.
      pausedRef.current = false;
      setPaused(false);
      // A mute is this session's choice, not a setting: the next session
      // starts with the microphone on.
      captureEngine.setMicMuted(false);
      // Closed from elsewhere: the recording still finishes its file.
      void sessionRecorder.end();
      if (ownsRunRef.current) {
        ownsRunRef.current = false;
        void captureEngine.stop();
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
    sessionRecorder.pause();
    // Flushed, not discarded: the words said just before Pause are submitted
    // and, since the engine run stays up while paused, transcribed (spec P8).
    void captureEngine.stop({ flush: true });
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
    // Flushed, and acknowledged, before the close IPC: the last words reach
    // main, which then waits (bounded) for them to be transcribed as part of
    // closing instead of discarding them.
    setSaving(true);
    try {
      await captureEngine.stop({ flush: true });
      // The audio file is finished and its manifest complete before the close
      // IPC, so History lists the call with its audio (bounded; never blocks End).
      await sessionRecorder.end();
      await close();
    } finally {
      setSaving(false);
    }
  }, [close]);

  const toggleMute = useCallback((): void => {
    captureEngine.setMicMuted(!captureEngine.getSnapshot().micMuted);
  }, []);

  return { paused, pause, resume, stop, saving, micMuted, toggleMute };
}
