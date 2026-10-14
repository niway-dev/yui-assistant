/** The box a display thumbnail has to fit in, in px: the design's 52 × 34 cell minus its border. */
const BOX = { width: 48, height: 28 } as const;

/**
 * A display thumbnail's size in px, at the display's real aspect ratio and as
 * large as the box allows — so a 16:10 laptop panel and a 21:9 ultrawide are
 * visibly different shapes instead of the same rectangle with a different name.
 */
export function thumbSize(width: number, height: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0))
    return { width: BOX.width, height: Math.round(BOX.width * 0.5625) };
  const scale = Math.min(BOX.width / width, BOX.height / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}
