import { useCallback, useEffect, useMemo, useState } from "react";
import type { SessionWindowLayout, WidgetState } from "@shared/types";

/** What the session window comes up as: the bar, with the panel under it (spec "Window lifecycle"). */
const DEFAULT_LAYOUT: SessionWindowLayout = { widget: "collapsed", panel: true };

export interface WindowLayoutState {
  layout: SessionWindowLayout;
  setWidget(state: WidgetState): void;
  toggleWidget(): void;
  setPanel(visible: boolean): void;
  togglePanel(): void;
}

/**
 * The one place the session window's layout lives (spec "Sizing").
 *
 * The renderer decides the layout and main follows it: `setLayout` is what
 * resizes the OS window (`resolveSessionWindowSize`), so every change has to
 * go through this hook — a component that flipped the panel in its own state
 * would leave the window sized for the layout before it. The reporting effect
 * runs on mount too, so main learns the initial layout without the person
 * touching anything.
 *
 * `onTogglePanel` is main relaying the `togglePanel` global shortcut, which
 * has to land in the same state the buttons write; subscribing here rather
 * than in the widget is what keeps the shortcut and the button doing exactly
 * one thing.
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

  const setPanel = useCallback((visible: boolean): void => {
    setLayout((current) => (current.panel === visible ? current : { ...current, panel: visible }));
  }, []);

  const togglePanel = useCallback((): void => {
    setLayout((current) => ({ ...current, panel: !current.panel }));
  }, []);

  useEffect(() => window.api.sessionWindow.onTogglePanel(togglePanel), [togglePanel]);

  return useMemo(
    () => ({ layout, setWidget, toggleWidget, setPanel, togglePanel }),
    [layout, setWidget, toggleWidget, setPanel, togglePanel],
  );
}
