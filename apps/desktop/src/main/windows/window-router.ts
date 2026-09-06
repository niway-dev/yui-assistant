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
  /** Which window keyboard moves / click-through act on right now — `null` unless a session is active or `sessionOnly` is set. */
  sessionTarget(): RoutedWindow | null;
}

/**
 * Which surface is visible follows the session lifecycle, and nothing else —
 * except `sessionOnly`, which is a hard invariant, not a branch in one
 * method: while it is set, the main window is never shown and the session
 * window is always the current surface, in every path (`start`, `showBase`,
 * `onSessionClosed`, `toggleVisibility`, `activate`, `sessionTarget`), not
 * only at launch. `isSessionActive()` is unaffected — it reports the real
 * session lifecycle, not which window `sessionOnly` pins.
 *
 * A closure over `sessionActive` and the two windows — no Electron import,
 * no side effects beyond `show`/`hide` on the windows it was given. The
 * composer in `src/main/index.ts` wires the real windows and their session
 * lifecycle events to this decision layer.
 */
export function createWindowRouter(options: WindowRouterOptions): WindowRouter {
  const { main, session, sessionOnly } = options;
  let sessionActive = false;

  // The session window is the current surface whenever a session is
  // running, or always, in harness mode — the one predicate every method
  // below defers to instead of reading `sessionActive` directly.
  const isSessionSurface = (): boolean => sessionOnly === true || sessionActive;
  // The only way any method reveals `main` — a no-op in harness mode, so
  // `sessionOnly` cannot be defeated by a path that forgot to check it.
  const showMain = (): void => {
    if (!sessionOnly) main.show();
  };

  return {
    isSessionActive: () => sessionActive,
    start: () => {
      if (isSessionSurface()) {
        session.show();
      } else {
        showMain();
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
      showMain();
    },
    showBase: () => {
      showMain();
    },
    toggleVisibility: () => {
      const target = isSessionSurface() ? session : main;
      if (target.isVisible()) {
        target.hide();
      } else {
        target.show();
      }
    },
    activate: () => {
      (isSessionSurface() ? session : main).show();
    },
    sessionTarget: () => (isSessionSurface() ? session : null),
  };
}
