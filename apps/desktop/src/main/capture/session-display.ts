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

/**
 * The display to capture, in precedence order: the widget's pick for this
 * session, then the display the running session froze at start
 * (`SessionSettings.captureDisplayId` — Home resolves "no preference" to the
 * primary display there, and the widget's "Screenshots from" row shows that
 * frozen value as chosen), then the global settings default.
 *
 * Before the frozen session display was read here, a session started with
 * no global preference captured whichever source `desktopCapturer` listed
 * first while the widget named the primary display — seen live on a
 * three-display Mac on 2026-10-19.
 */
export function effectiveCaptureDisplayId(
  session: SessionDisplay,
  sessionSettingsDisplayId: string | null,
  settingsDisplayId: string | null,
): string | null {
  return session.get() ?? sessionSettingsDisplayId ?? settingsDisplayId;
}
