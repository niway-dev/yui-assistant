import { useEffect, useRef, useState } from "react";

/**
 * Whether the panel window is on screen, as this window sees it (spec "The
 * widget's controls": the panel toggle names what the next press will do).
 *
 * The panel is a different OS window, so this window cannot look: it reads
 * the current answer once and then follows main's broadcast. Three things
 * change that answer — this widget's toggle, the panel's own collapse button
 * and the `togglePanel` shortcut — and all three reach the same broadcast,
 * because main sends it from the panel window's own `show`/`hide` rather than
 * from any of the callers.
 *
 * The seed is dropped if a broadcast has already landed: `isVisible()` is an
 * IPC round trip, and a session that starts inside it would otherwise be
 * overwritten by the older answer.
 */
export function usePanelVisibility(): boolean {
  const [visible, setVisible] = useState(false);
  const broadcastSeen = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = window.api.panel.onVisibilityChanged((next) => {
      broadcastSeen.current = true;
      setVisible(next);
    });
    void window.api.panel.isVisible().then((seeded) => {
      if (cancelled || broadcastSeen.current) return;
      setVisible(seeded);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return visible;
}
