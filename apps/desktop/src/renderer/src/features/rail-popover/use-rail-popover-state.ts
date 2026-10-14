import { useEffect, useState } from "react";
import type { RailPopoverState } from "@shared/types";

/**
 * What the popover draws: main's state, read once on mount and then followed.
 * `null` while the popover is closed, which is when it renders nothing — so the
 * next time it opens it can only ever show what it was just given.
 */
export function useRailPopoverState(): RailPopoverState | null {
  const [state, setState] = useState<RailPopoverState | null>(null);

  useEffect(() => {
    let cancelled = false;
    let pushed = false;
    const unsubscribe = window.api.railPopover.onState((next) => {
      pushed = true;
      setState(next);
    });
    void window.api.railPopover.getState().then((seeded) => {
      if (!cancelled && !pushed) setState(seeded);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return state;
}
