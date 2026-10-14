/**
 * The two pure labels the rail's selector popovers put on their rows. Kept
 * out of the components so the rules are written once and tested alone.
 */

export type MicMeta = "builtIn" | "bluetooth" | "continuity" | "usb";

/**
 * What kind of microphone a device is, guessed from its name. The OS gives a
 * renderer a label and nothing else (no transport type), so this is a
 * heuristic: a name that matches none of the patterns gets no meta line
 * rather than a wrong one. The patterns can overlap ("iPhone USB Audio"),
 * so the more specific transports are tested before the generic names.
 */
export function inferMicMeta(label: string): MicMeta | null {
  if (/iphone/i.test(label)) return "continuity";
  if (/airpods|bluetooth|bose|sony wh|beats/i.test(label)) return "bluetooth";
  if (/usb/i.test(label)) return "usb";
  if (/built-in|macbook/i.test(label)) return "builtIn";
  return null;
}

/**
 * A display's resolution class from its *physical* pixels. Physical size in
 * inches is not available to an Electron app, so the chip says what is known:
 * the pixel count, in the names people use for it.
 */
export function resolutionClass(width: number, height: number, scaleFactor: number): string {
  const pixelsWide = Math.round(width * (scaleFactor > 0 ? scaleFactor : 1));
  const pixelsHigh = Math.round(height * (scaleFactor > 0 ? scaleFactor : 1));
  if (pixelsWide >= 7600) return "8K";
  if (pixelsWide >= 5000) return "5K";
  if (pixelsWide >= 3700) return "4K";
  if (pixelsWide >= 2880) return "3K";
  if (pixelsWide >= 2400) return "1440p";
  if (pixelsWide >= 1800) return "1080p";
  if (pixelsWide >= 1200) return "720p";
  return `${pixelsHigh}p`;
}
