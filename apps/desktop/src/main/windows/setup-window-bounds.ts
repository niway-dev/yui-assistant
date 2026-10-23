export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Logical px. Wide enough for the rail plus the widest stage, with no scrolling on the common path. */
export const SETUP_WINDOW_SIZE = { width: 960, height: 680 } as const;

/**
 * Where the setup wizard's fixed-size window goes: the setup size clamped to
 * the display's work area (a small laptop screen gets a smaller window, never
 * one that spills off it), centred on that work area. Pure so the clamping and
 * centring are testable without a display.
 */
export function setupWindowBounds(workArea: Rect): Rect {
  const width = Math.min(SETUP_WINDOW_SIZE.width, workArea.width);
  const height = Math.min(SETUP_WINDOW_SIZE.height, workArea.height);
  return {
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
    width,
    height,
  };
}

export interface MainWindowModeTarget {
  getBounds(): Rect;
  /** Work area of the display the window is currently on. */
  getWorkArea(): Rect;
  setBounds(bounds: Rect): void;
  setMinimumSize(width: number, height: number): void;
  setResizable(resizable: boolean): void;
}

export interface MainWindowModeController {
  setMode(mode: "setup" | "app"): void;
  isSetup(): boolean;
  /**
   * Follows the screen-share status (issue #279): while hidden the window
   * edges must not show OS resize cursors, so resizing is locked even in the
   * normal layout.
   */
  setCaptureHidden(hidden: boolean): void;
}

/**
 * Switches a window between its normal layout and the setup layout. Entering
 * setup remembers the bounds the window had; leaving restores them and the
 * normal minimum size. Repeated calls with the same mode do nothing, so a
 * re-mounting renderer cannot overwrite the remembered bounds with the setup
 * bounds.
 *
 * Resizability has two owners that must agree, so it is derived in one place:
 * the window is resizable only outside setup AND while visible in screen
 * share. Leaving setup while hidden therefore keeps it locked.
 */
export function createMainWindowModeController(
  target: MainWindowModeTarget,
  normalMinSize: { width: number; height: number },
): MainWindowModeController {
  let previous: Rect | null = null;
  let captureHidden = false;
  const applyResizable = (): void => target.setResizable(previous === null && !captureHidden);
  const setMode = (mode: "setup" | "app"): void => {
    if (mode === "setup") {
      if (previous) return;
      previous = target.getBounds();
      const bounds = setupWindowBounds(target.getWorkArea());
      // Lower the minimum first: a larger one would refuse the smaller bounds.
      target.setMinimumSize(bounds.width, bounds.height);
      target.setBounds(bounds);
      applyResizable();
      return;
    }
    if (!previous) return;
    const restore = previous;
    previous = null;
    applyResizable();
    target.setMinimumSize(normalMinSize.width, normalMinSize.height);
    target.setBounds(restore);
  };
  const setCaptureHidden = (hidden: boolean): void => {
    captureHidden = hidden;
    applyResizable();
  };
  // While in setup the stored bounds must not follow the window.
  return { setMode, isSetup: () => previous !== null, setCaptureHidden };
}
