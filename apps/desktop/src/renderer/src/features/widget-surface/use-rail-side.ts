import { useEffect, useRef, useState } from "react";
import type { RailSide } from "@shared/types";

/**
 * Which display edge the rail is on, as main reports it. The rail draws its
 * rounded inner corners, its chevrons and its panel icon from this, so it must
 * follow main's own placement (a drag snapping it, a shortcut, a display going
 * away) rather than a belief of its own.
 *
 * Same shape as `usePanelVisibility`: one read, then the broadcast, and a
 * broadcast that lands before the read resolves wins over it.
 */
export function useRailSide(): RailSide {
  const [side, setSide] = useState<RailSide>("right");
  const broadcastSeen = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = window.api.sessionWindow.onSideChanged((next) => {
      broadcastSeen.current = true;
      setSide(next);
    });
    void window.api.sessionWindow.getSide().then((seeded) => {
      if (cancelled || broadcastSeen.current) return;
      setSide(seeded);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return side;
}
