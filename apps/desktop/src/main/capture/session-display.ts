/**
 * The display the person picked in the widget for the running session.
 *
 * `AppSettings.captureDisplayId` is the default every session starts from.
 * Switching the display in the widget mid-session is a choice for this call
 * only, so it is held here instead of being written to settings — and every
 * consumer that captures "the screen" (Capture, Analyze screen, the Windows
 * display-media handler) reads this first. Before this existed the widget's
 * picker moved only the renderer's audio source, and screenshots kept coming
 * from the settings display.
 */
export interface SessionDisplay {
  /** The display picked for this session, or `null` when none was picked. */
  get(): string | null;
  set(displayId: string | null): void;
  /** Forgets the pick; called when a session starts and when it closes. */
  clear(): void;
}

export function createSessionDisplay(): SessionDisplay {
  let picked: string | null = null;
  return {
    get: () => picked,
    set: (displayId) => {
      picked = displayId;
    },
    clear: () => {
      picked = null;
    },
  };
}

/** The display to capture: the session's pick, else the settings default. */
export function effectiveCaptureDisplayId(
  session: SessionDisplay,
  settingsDisplayId: string | null,
): string | null {
  return session.get() ?? settingsDisplayId;
}
