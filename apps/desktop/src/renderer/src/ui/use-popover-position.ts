import { useLayoutEffect, useState, type CSSProperties, type RefObject } from "react";

export interface PopoverPositionInput {
  trigger: { top: number; bottom: number; left: number; width: number };
  contentHeight: number;
  contentWidth: number;
  viewport: { width: number; height: number };
  /** The tallest the list is allowed to be before it scrolls. */
  cap?: number;
  /** Space between the trigger and the list. */
  gap?: number;
  /** Space kept free at the window edge. */
  margin?: number;
}

export interface PopoverPosition {
  placement: "below" | "above";
  /** Set when placed below. */
  top?: number;
  /** Set when placed above: anchored to the trigger so the list grows upward. */
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

/**
 * Where a list opens so the window edge never clips it: below the trigger when
 * it fits, else above, else on the roomier side with a `maxHeight` so it
 * scrolls. Horizontally it is at least as wide as the trigger and is nudged
 * left when it would cross the right edge.
 */
export function popoverPosition({
  trigger,
  contentHeight,
  contentWidth,
  viewport,
  cap = 320,
  gap = 4,
  margin = 8,
}: PopoverPositionInput): PopoverPosition {
  const below = viewport.height - trigger.bottom - gap - margin;
  const above = trigger.top - gap - margin;
  const desired = Math.min(contentHeight, cap);

  const width = Math.min(Math.max(trigger.width, contentWidth), viewport.width - 2 * margin);
  const left = Math.max(margin, Math.min(trigger.left, viewport.width - width - margin));

  const placeBelow = desired <= below || (desired > above && below >= above);
  const room = placeBelow ? below : above;
  const maxHeight = Math.max(0, Math.min(cap, room));

  return placeBelow
    ? { placement: "below", top: trigger.bottom + gap, left, width, maxHeight }
    : {
        placement: "above",
        bottom: viewport.height - trigger.top + gap,
        left,
        width,
        maxHeight,
      };
}

/**
 * Measures the trigger and the open list and returns the `position: fixed`
 * style that keeps the list inside the window, or `null` for the first render,
 * before there is anything to measure. The caller closes the list on resize and
 * scroll, so the measurement is taken once per opening.
 */
export function usePopoverPosition(
  triggerRef: RefObject<HTMLElement | null>,
  popoverRef: RefObject<HTMLElement | null>,
  open: boolean,
): { style: CSSProperties; placement: "below" | "above" } | null {
  const [position, setPosition] = useState<PopoverPosition | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) return;
    const rect = trigger.getBoundingClientRect();
    setPosition(
      popoverPosition({
        trigger: rect,
        contentHeight: popover.scrollHeight,
        contentWidth: popover.scrollWidth,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      }),
    );
  }, [triggerRef, popoverRef, open]);

  if (!position) return null;
  const { placement, top, bottom, left, width, maxHeight } = position;
  // The stylesheet pins the unmeasured list to `top: 0` so it can be measured.
  // The edge this placement does not set must go back to `auto`, or a list
  // placed above keeps that `top: 0` next to its `bottom` and is stretched
  // from the window's top edge instead of hanging over the trigger.
  return {
    placement,
    style: { top: top ?? "auto", bottom: bottom ?? "auto", left, width, maxHeight },
  };
}
