import { useEffect, useRef, useState } from "react";
import type { PanelTab } from "@shared/types";

/**
 * The tab the panel window is showing, as this window sees it — the rail
 * highlights its Checklist row while the panel is on that tab. The panel
 * reports every change to main, main rebroadcasts, and this reads once and
 * then follows.
 */
export function usePanelTab(): PanelTab {
  const [tab, setTab] = useState<PanelTab>("thread");
  const broadcastSeen = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = window.api.panel.onTabChanged((next) => {
      broadcastSeen.current = true;
      setTab(next);
    });
    void window.api.panel.getTab().then((seeded) => {
      if (cancelled || broadcastSeen.current) return;
      setTab(seeded);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return tab;
}
