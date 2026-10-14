import { useEffect, useRef, useState } from "react";

/**
 * Whether the person placed the panel by hand, as main reports it
 * (`rail-controller.ts` owns the flag). While true the rail no longer moves
 * the panel and the header offers "Return beside rail". Read once, then
 * follow the broadcast, the broadcast winning if it lands first.
 */
export function usePanelMoved(): boolean {
  const [moved, setMoved] = useState(false);
  const broadcastSeen = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = window.api.panel.onMovedChanged((next) => {
      broadcastSeen.current = true;
      setMoved(next);
    });
    void window.api.panel.getMoved().then((seeded) => {
      if (cancelled || broadcastSeen.current) return;
      setMoved(seeded);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return moved;
}
