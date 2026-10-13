import { useEffect, useState } from "react";
import { STOPPED_HEALTH } from "@invisible-assistant/overlay-core/transcription-health";
import type { TranscriptionEngineState } from "@shared/types";

/**
 * What the renderer knows before main has answered: nothing is running. Never
 * shown as a claim about the engine — `getState()` replaces it on the first
 * tick, and every later change arrives over `transcription:state-changed`.
 */
const INITIAL: TranscriptionEngineState = {
  status: "stopped",
  engineRunId: null,
  modelId: "",
  detail: null,
  queueDepth: 0,
  inFlight: false,
  speakingChannels: [],
  droppedCount: 0,
  health: STOPPED_HEALTH,
};

/**
 * The renderer's live view of the transcription engine (spec §7/§8): seeded
 * from `transcription.getState()` so a component mounting mid-session sees the
 * real state immediately, then kept current by main's broadcasts. Main stays
 * the single source of truth — nothing here derives or guesses a status.
 */
export function useTranscriptionState(): TranscriptionEngineState {
  const [state, setState] = useState<TranscriptionEngineState>(INITIAL);

  useEffect(() => {
    let cancelled = false;
    /**
     * A broadcast that arrived while `getState()` was still in flight is newer
     * than its answer — main had already moved on when it replied. Seeding
     * over it would show a state main has left, with nothing to correct it
     * until the next change.
     */
    let broadcast = false;
    void window.api.transcription.getState().then((seeded) => {
      if (!cancelled && !broadcast) setState(seeded);
    });
    const unsubscribe = window.api.transcription.onStateChanged((next) => {
      broadcast = true;
      setState(next);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return state;
}
