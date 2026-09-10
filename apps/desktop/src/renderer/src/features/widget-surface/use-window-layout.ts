import { useCallback, useEffect, useMemo, useState } from "react";
import type { SessionWindowLayout, WidgetState } from "@shared/types";

/** What the widget window comes up as: the bar (spec "Window lifecycle"). */
const DEFAULT_LAYOUT: SessionWindowLayout = { widget: "collapsed" };

export interface WindowLayoutState {
  layout: SessionWindowLayout;
  setWidget(state: WidgetState): void;
  toggleWidget(): void;
  /**
   * The expanded card's measured content height. Reporting the same number
   * twice is a no-op, so an observer may call this as often as it likes.
   */
  reportExpandedHeight(height: number): void;
}

/**
 * The one place the widget window's state lives (spec "Position, size and
 * persistence").
 *
 * The renderer decides which state the widget is in and main follows it:
 * `setLayout` is what resizes the OS window (`resolveSessionWindowSize`), so
 * every change has to go through this hook — a component that expanded the
 * widget in its own state would leave the window sized for the state before
 * it. The reporting effect runs on mount too, so main learns the initial
 * state without the person touching anything.
 *
 * The panel used to be the other half of this hook: it lived inside this same
 * window, so showing and hiding it was renderer state main had to resize
 * around, and the `togglePanel` shortcut had to be relayed back here to land
 * in the same place the buttons wrote. The panel is its own OS window now —
 * the router shows and hides it, and `panel:collapse` is how its own button
 * asks — so none of that is this window's business any more.
 */
export function useWindowLayout(initial?: SessionWindowLayout): WindowLayoutState {
  const [layout, setLayout] = useState<SessionWindowLayout>(initial ?? DEFAULT_LAYOUT);

  useEffect(() => {
    void window.api.sessionWindow.setLayout(layout);
  }, [layout]);

  const setWidget = useCallback((widget: WidgetState): void => {
    setLayout((current) => (current.widget === widget ? current : { ...current, widget }));
  }, []);

  const toggleWidget = useCallback((): void => {
    setLayout((current) => ({
      ...current,
      widget: current.widget === "collapsed" ? "expanded" : "collapsed",
    }));
  }, []);

  const reportExpandedHeight = useCallback((height: number): void => {
    if (!Number.isFinite(height) || height <= 0) return;
    const rounded = Math.round(height);
    // Same number, same object: the reporting effect keys on `layout`, so
    // returning a new object for an unchanged measurement would send an IPC
    // message on every animation frame the observer fires.
    setLayout((current) =>
      current.expandedHeight === rounded ? current : { ...current, expandedHeight: rounded },
    );
  }, []);

  return useMemo(
    () => ({ layout, setWidget, toggleWidget, reportExpandedHeight }),
    [layout, setWidget, toggleWidget, reportExpandedHeight],
  );
}
