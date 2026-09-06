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

export interface WindowRouterOptions {
  main: RoutedWindow;
  /** `show` must be the overlay's `restore()` (never steals focus). */
  session: RoutedWindow;
  /** Test harness only (`OVERLAY_ACCEPTANCE_MARKER_COLOR`): the session window is the only window, shown at once. */
  sessionOnly?: boolean;
}

export interface WindowRouter {
  isSessionActive(): boolean;
  /** Called at launch, after both windows exist. */
  start(): void;
  onSessionStarted(): void;
  onSessionClosed(): void;
  /** The profile chevron and the `showBaseApp` shortcut: the base app comes forward, the session keeps running. */
  showBase(): void;
  /** The `toggleVisibility` shortcut: acts on the session window during a session, the main window otherwise. */
  toggleVisibility(): void;
  /** Dock/tray "bring it forward": the window for the current state, always shown. */
  activate(): void;
  /** Which window keyboard moves / click-through act on right now — `null` when there is no session. */
  sessionTarget(): RoutedWindow | null;
}

/**
 * Which surface is visible follows the session lifecycle, and nothing else.
 * A closure over `sessionActive` and the two windows — no Electron import,
 * no side effects beyond `show`/`hide` on the windows it was given. The
 * composer in `src/main/index.ts` wires the real windows and their session
 * lifecycle events to this decision layer.
 */
export function createWindowRouter(options: WindowRouterOptions): WindowRouter {
  const { main, session, sessionOnly } = options;
  let sessionActive = false;

  return {
    isSessionActive: () => sessionActive,
    start: () => {
      if (sessionOnly) {
        session.show();
      } else {
        main.show();
      }
    },
    onSessionStarted: () => {
      sessionActive = true;
      main.hide();
      session.show();
    },
    onSessionClosed: () => {
      sessionActive = false;
      session.hide();
      main.show();
    },
    showBase: () => {
      main.show();
    },
    toggleVisibility: () => {
      const target = sessionActive ? session : main;
      if (target.isVisible()) {
        target.hide();
      } else {
        target.show();
      }
    },
    activate: () => {
      (sessionActive ? session : main).show();
    },
    sessionTarget: () => (sessionActive ? session : null),
  };
}
