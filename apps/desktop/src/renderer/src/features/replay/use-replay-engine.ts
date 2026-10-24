import { useEffect, useState } from "react";
import type { ReplayEngine, ReplayEngineSnapshot } from "@shared/types";

/**
 * The engine's snapshot as React state: every pushed change (play, seek,
 * mixer…) through `subscribe`, and the moving playhead by reading
 * `snapshot()` once per animation frame while it plays (the real engine
 * derives the position from the audio clock and does not push it).
 */
export function useReplaySnapshot(engine: ReplayEngine | null): ReplayEngineSnapshot | null {
  const [snapshot, setSnapshot] = useState<ReplayEngineSnapshot | null>(() =>
    engine ? engine.snapshot() : null,
  );

  useEffect(() => {
    if (!engine) {
      setSnapshot(null);
      return;
    }
    setSnapshot(engine.snapshot());
    return engine.subscribe(setSnapshot);
  }, [engine]);

  const playing = snapshot?.state === "playing";
  useEffect(() => {
    if (!engine || !playing || typeof requestAnimationFrame !== "function") return;
    let frame = 0;
    const step = (): void => {
      const next = engine.snapshot();
      setSnapshot((current) =>
        current && current.positionMs === next.positionMs && current.state === next.state
          ? current
          : next,
      );
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [engine, playing]);

  return snapshot;
}
