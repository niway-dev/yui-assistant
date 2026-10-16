import { useEffect, useState } from "react";
import { RAIL_SWAP } from "@shared/rail-swap";
import type { WidgetState } from "@shared/types";

/**
 * The state the rail draws, a beat behind the one it was asked for. Main
 * slides the old rail into the wall first (`RAIL_SWAP.outMs`) and only then
 * changes the window's size, so the old content stays until it is out of
 * sight: switching at once put a 60px rail in a 280px window for the whole
 * slide, floating mid-screen. Never delayed on first mount; `delayMs` 0
 * switches at once.
 */
export function useShownRailState(
  state: WidgetState,
  delayMs: number = RAIL_SWAP.outMs,
): WidgetState {
  const [shown, setShown] = useState(state);
  useEffect(() => {
    if (state === shown || delayMs <= 0) return;
    const timer = setTimeout(() => setShown(state), delayMs);
    return () => clearTimeout(timer);
  }, [state, shown, delayMs]);
  return delayMs <= 0 ? state : shown;
}
