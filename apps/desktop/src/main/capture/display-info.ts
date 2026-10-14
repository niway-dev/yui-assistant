import type { CaptureDisplayOption } from "@shared/types";

/** The part of an Electron `Display` the app reads, so tests need no Electron. */
export interface DisplayLike {
  id: number;
  label: string;
  size: { width: number; height: number };
  scaleFactor: number;
  internal: boolean;
}

/**
 * What a display is called. The platform's own label when it has one ("Built-in
 * Retina Display", "DELL U2723QE"), otherwise its position in the list: the
 * name the rail's trigger and menu show, and the one "Yui stays on …" uses.
 */
export function displayName(display: Pick<DisplayLike, "label">, index: number): string {
  const label = display.label.trim();
  return label.length > 0 ? label : `Display ${index + 1}`;
}

/** One display as the pickers list it. `id` is `String(Display.id)`, matched against `desktopCapturer`'s `display_id` string. */
export function toCaptureDisplayOption(
  display: DisplayLike,
  index: number,
  primaryId: number,
): CaptureDisplayOption {
  return {
    id: String(display.id),
    label: `Display ${index + 1} (${display.size.width}×${display.size.height})`,
    isPrimary: display.id === primaryId,
    width: display.size.width,
    height: display.size.height,
    name: displayName(display, index),
    scaleFactor: display.scaleFactor,
    internal: display.internal,
  };
}
