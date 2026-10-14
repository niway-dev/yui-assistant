import { useEffect, useState } from "react";

/** How long the rail's flash lasts: the design's ~420 ms fade. */
export const CAPTURE_FLASH_MS = 420;

/**
 * True for a moment after a screenshot was actually taken, by any path: the
 * rail's Capture button, the analyze-screen shortcut or an Ask that attaches
 * the screen. It follows main's `thread:screenshot-captured` broadcast, not
 * the button, so the shortcut flashes the rail too. The returned `count` goes
 * up on every capture, so a second one during a flash restarts the animation.
 */
export function useCaptureFlash(): { flashing: boolean; count: number } {
  const [count, setCount] = useState(0);
  const [flashing, setFlashing] = useState(false);

  useEffect(
    () =>
      window.api.thread.onScreenshotCaptured(() => {
        setCount((current) => current + 1);
        setFlashing(true);
      }),
    [],
  );

  useEffect(() => {
    if (!flashing) return;
    const timer = setTimeout(() => setFlashing(false), CAPTURE_FLASH_MS);
    return () => clearTimeout(timer);
  }, [flashing, count]);

  return { flashing, count };
}
