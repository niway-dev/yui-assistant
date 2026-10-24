import { createContext, useContext } from "react";

/**
 * What the Call replay page lends the cards below it (the recap's evidence
 * chips, and later the parts' separators): move the playhead, and point at a
 * transcript segment. Provided by `ReplayPage` around its `children`.
 */
export interface ReplayPageControls {
  /** Audio is available: `seek` moves the playhead. Without it `seek` does nothing. */
  hasAudio: boolean;
  /** The call's `startedAt` (epoch ms): `sessionMs = t - startedAt`. */
  startedAt: number;
  /** Moves the playhead to `sessionMs`, clamped to the part. */
  seek: (sessionMs: number) => void;
  /**
   * Highlights one transcript segment (`speechSegmentKey`) and scrolls the
   * transcript panel to it, showing every speaker so it is on the list. With
   * no audio this is all an evidence chip does.
   */
  highlightSegment: (key: string) => void;
  /** The segment last highlighted, or `null`. */
  highlightedKey: string | null;
}

export const ReplayPageContext = createContext<ReplayPageControls | null>(null);

/** `null` outside a `ReplayPage` (a card rendered on its own, as in a test). */
export function useReplayPage(): ReplayPageControls | null {
  return useContext(ReplayPageContext);
}
