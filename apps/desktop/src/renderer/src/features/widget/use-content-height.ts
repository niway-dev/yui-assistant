import { useEffect, useRef } from "react";

/** Two 1px borders, plus a pixel of slack so a fractional layout cannot land a hair over. */
const CHROME = 3;

/**
 * Reports how tall a scroll box's *content* is, whenever that changes.
 *
 * The rail's window is sized from this, in both states: its height depends on what
 * the session is doing — a profile summary line, a paused note, a pending
 * warning — and a window sized to a constant is wrong in every state but the
 * one the constant was measured in. Too small and the card scrolls with its
 * last row cut off; too large and the surplus shows as empty window around the
 * glass.
 *
 * `scrollHeight` and not `getBoundingClientRect()`: the box is sized by the
 * window this measurement decides, so measuring the box would close a loop —
 * the window grows to the reported height, the box grows with the window, and
 * the next measurement reports the box again. `scrollHeight` is the content's,
 * whatever the box is doing around it.
 *
 * `ResizeObserver` is absent in jsdom, so this is a no-op under test and the
 * layout keeps whatever height it already had — which is exactly the fallback
 * `resolveSessionWindowSize` is written for.
 */
export function useContentHeight(
  enabled: boolean,
  onHeight: (height: number) => void,
  /**
   * Changes when the measured element's tree is rebuilt wholesale — the rail
   * swapping its slim and expanded content — so the observers re-attach and
   * report the new height at once instead of waiting for a mutation.
   */
  resetKey?: string,
): (element: HTMLElement | null) => void {
  const elementRef = useRef<HTMLElement | null>(null);
  const onHeightRef = useRef(onHeight);
  onHeightRef.current = onHeight;

  useEffect(() => {
    const element = elementRef.current;
    if (!enabled || !element || typeof ResizeObserver === "undefined") return;

    const report = (): void => onHeightRef.current(Math.ceil(element.scrollHeight) + CHROME);
    report();

    // Two observers, because content changes in two ways and each is blind to
    // the other's. A row growing — a profile name wrapping to a second line —
    // resizes something already there. A row *appearing* — the paused note,
    // the pending warning — resizes nothing at all, and if the box is already
    // capped by the window it does not resize either; only the tree changed.
    const resize = new ResizeObserver(report);
    resize.observe(element);
    for (const child of element.children) resize.observe(child);

    const mutations = new MutationObserver(() => {
      for (const child of element.children) resize.observe(child);
      report();
    });
    mutations.observe(element, { childList: true, subtree: true, characterData: true });

    return () => {
      resize.disconnect();
      mutations.disconnect();
    };
  }, [enabled, resetKey]);

  return (element: HTMLElement | null): void => {
    elementRef.current = element;
  };
}
