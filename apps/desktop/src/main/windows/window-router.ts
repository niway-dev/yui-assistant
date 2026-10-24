/**
 * The subset of `BrowserWindow` this module needs — narrowed so the router
 * stays pure and tests can pass a plain fake instead of a live Electron
 * window.
 */
export interface RoutedWindow {
  show(): void;
  hide(): void;
  isVisible(): boolean;
}

/**
 * Whether the app is listed where the OS shows a running app — on macOS the
 * Dock, the Cmd+Tab switcher and the tray icon in the menu bar (ADR-0079).
 * Narrowed to one method for the same reason `RoutedWindow` is: the router
 * decides *when*, the composer supplies *how*.
 */
export interface AppSwitcherPresence {
  setListed(listed: boolean): void;
}

export interface WindowRouterOptions {
  main: RoutedWindow;
  /** The widget: shown for the whole session, never hidden by any action. */
  widget: RoutedWindow;
  /** The panel: shown with the session, and toggled independently while it runs. */
  panel: RoutedWindow;
  /**
   * How long the widget stays up after a session closes, so the rail can show
   * its "Session ended" card. 0 (the default) hides it at once. A session
   * started inside the delay cancels the pending hide.
   */
  widgetLingerMs?: number;
  /** Test harness only (`OVERLAY_ACCEPTANCE_MARKER_COLOR`): the widget is the only window, shown at once. */
  widgetOnly?: boolean;
  /** Listed while the base app is the surface, unlisted for the whole session. Absent where the platform needs nothing done. */
  appSwitcherPresence?: AppSwitcherPresence;
}

export interface WindowRouter {
  isSessionActive(): boolean;
  /** Called at launch, after all three windows exist. */
  start(): void;
  onSessionStarted(): void;
  onSessionClosed(): void;
  /** The profile chevron and the `showBaseApp` shortcut: the base app comes forward, the session keeps running. */
  showBase(): void;
  /** `togglePanel`: flips the panel's visibility. A no-op with no session — there is no panel to show. */
  togglePanel(): void;
  /** The rail asking for a tab or an Ask: shows the panel if it is hidden, never hides it. A no-op with no session. */
  showPanel(): void;
  /** Whether the panel is on screen right now, so the renderer can be told what it is. */
  isPanelVisible(): boolean;
  /** Dock/tray "bring it forward": the window for the current state, always shown. */
  activate(): void;
  /** Which window click-through acts on — the widget, or `null` with no session. */
  widgetTarget(): RoutedWindow | null;
}

/**
 * Which surface is visible follows the session lifecycle, and nothing else —
 * except `widgetOnly`, which is a hard invariant, not a branch in one
 * method: while it is set, the main window is never shown and the widget is
 * always the current surface, in every path (`start`, `showBase`,
 * `onSessionClosed`, `togglePanel`, `activate`, `widgetTarget`), not only at
 * launch — and the panel is never shown either, exactly as main is not.
 * `isSessionActive()` is unaffected — it reports the real session lifecycle,
 * not which window `widgetOnly` pins.
 *
 * With `widgetLingerMs`, the widget outlives the session by that long (the
 * rail's "Session ended" card) and is then hidden unless a new session began.
 *
 * Nothing in this module ever hides the widget: `toggleVisibility()` does
 * not exist here because the widget is the status light for a session that
 * is invisible to screen capture by construction — hiding it protects
 * nobody. Only `main` and `panel` are ever hidden, and only by the session
 * lifecycle or `togglePanel`.
 *
 * The app's presence in the OS (app switcher and tray icon) follows the same
 * predicate as the surface does: listed while the base app is the surface —
 * someone configuring the app must be able to Cmd+Tab back to it — and
 * unlisted for as long as the widget is. `showBase()` during a session does
 * not relist it: the session is still running, and that is what the presence
 * tracks.
 *
 * A closure over `sessionActive`, `panelVisible` and the three windows — no
 * Electron import, no side effects beyond `show`/`hide` on the windows it
 * was given. The composer in `src/main/index.ts` wires the real windows and
 * their session lifecycle events to this decision layer.
 */
export function createWindowRouter(options: WindowRouterOptions): WindowRouter {
  const { main, widget, panel, widgetOnly, appSwitcherPresence, widgetLingerMs = 0 } = options;
  let sessionActive = false;
  // The pending hide of a lingering widget, if a session closed recently.
  let lingerTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelLinger = (): void => {
    if (lingerTimer === null) return;
    clearTimeout(lingerTimer);
    lingerTimer = null;
  };
  // Whether the panel should be on screen whenever it is allowed to be at
  // all — reset to `true` at the start of every session (spec: the panel
  // always reopens visible) and flipped only by `togglePanel` while one
  // runs.
  let panelVisible = false;

  // The widget is the current surface whenever a session is running, or
  // always, in harness mode — the one predicate every method below defers
  // to instead of reading `sessionActive` directly.
  const isWidgetSurface = (): boolean => widgetOnly === true || sessionActive;
  // The only way any method reveals `main` — a no-op in harness mode, so
  // `widgetOnly` cannot be defeated by a path that forgot to check it.
  const showMain = (): void => {
    if (!widgetOnly) main.show();
  };
  // The only way any method reveals `panel` — a no-op in harness mode, for
  // the same reason `showMain` is: under `widgetOnly` the widget is the only
  // window, ever.
  const showPanel = (): void => {
    if (!widgetOnly) panel.show();
  };
  // Always before the windows change, in both directions: the presence is a
  // process-level switch, and the surface it belongs to is shown after it.
  const syncAppSwitcherPresence = (): void => {
    appSwitcherPresence?.setListed(!isWidgetSurface());
  };

  return {
    isSessionActive: () => sessionActive,
    start: () => {
      syncAppSwitcherPresence();
      if (isWidgetSurface()) {
        widget.show();
      } else {
        showMain();
      }
    },
    onSessionStarted: () => {
      cancelLinger();
      sessionActive = true;
      syncAppSwitcherPresence();
      main.hide();
      widget.show();
      panelVisible = true;
      showPanel();
    },
    onSessionClosed: () => {
      sessionActive = false;
      syncAppSwitcherPresence();
      cancelLinger();
      if (widgetLingerMs > 0) {
        lingerTimer = setTimeout(() => {
          lingerTimer = null;
          // A session that began meanwhile owns the widget again.
          if (!sessionActive) widget.hide();
        }, widgetLingerMs);
      } else {
        widget.hide();
      }
      panel.hide();
      showMain();
    },
    showBase: () => {
      showMain();
    },
    togglePanel: () => {
      if (!sessionActive) return;
      panelVisible = !panelVisible;
      if (panelVisible) {
        showPanel();
      } else {
        panel.hide();
      }
    },
    showPanel: () => {
      if (!sessionActive) return;
      panelVisible = true;
      showPanel();
    },
    isPanelVisible: () => panel.isVisible(),
    activate: () => {
      (isWidgetSurface() ? widget : main).show();
    },
    widgetTarget: () => (isWidgetSurface() ? widget : null),
  };
}
