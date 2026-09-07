import { useEffect, useRef, useState } from "react";

/** One tick per second — the display has second resolution, so anything finer would only burn renders. */
const TICK_MS = 1_000;

/**
 * `mm:ss`, with hours rolling into the minutes field rather than growing an
 * hours field: the widget's bar has one fixed slot for the timer, and a
 * two-hour call reading `120:14` keeps that slot the same width it had at
 * `00:14`.
 */
function formatElapsed(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / TICK_MS));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * How long this session has been *capturing* — the widget's timer (spec
 * "Widget — expanded", "Pause and Stop").
 *
 * Not simply `now - startedAt`: pausing stops capture while the session stays
 * open, and a timer that kept climbing through a pause would claim minutes of
 * conversation the app never heard. The time spent paused is accumulated and
 * subtracted, so the reading freezes on pause and continues from exactly that
 * reading on resume instead of jumping forward.
 *
 * `startedAt` is main's own timestamp for the session (`CurrentSession`), never
 * a value this window makes up; `null` (no session) reads `00:00`.
 */
export function useElapsed(startedAt: number | null, paused: boolean): string {
  const [elapsedMs, setElapsedMs] = useState(0);
  /** Total ms spent paused during this session. */
  const pausedTotalRef = useRef(0);
  /** When the current pause began, or `null` while running. */
  const pausedAtRef = useRef<number | null>(null);

  // A different session (or none) is a different clock: nothing about the
  // previous one's pauses carries over. Declared before the ticking effect so
  // it has already reset the accumulator when that one runs.
  useEffect(() => {
    pausedTotalRef.current = 0;
    pausedAtRef.current = null;
    setElapsedMs(0);
  }, [startedAt]);

  useEffect(() => {
    if (startedAt === null) return;

    if (paused) {
      // No interval and no state change: the last reading stays on screen,
      // which is what "the timer stops" means here.
      pausedAtRef.current = Date.now();
      return;
    }

    if (pausedAtRef.current !== null) {
      pausedTotalRef.current += Date.now() - pausedAtRef.current;
      pausedAtRef.current = null;
    }

    const tick = (): void => setElapsedMs(Date.now() - startedAt - pausedTotalRef.current);
    // Immediately, not only after the first interval: a widget that mounts
    // mid-session must show the real elapsed time at once, not `00:00` for a
    // second.
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [startedAt, paused]);

  return formatElapsed(elapsedMs);
}
