/**
 * Pure "move by 10% of the work area" arithmetic for the four
 * `moveOverlay*` shortcut actions (`09-reimplementation-reference.md` §8:
 * "Moves by 10% of the primary work area"). Kept free of any `electron`
 * import and separate from `overlay-window.ts`'s `moveBy`, which is the only
 * place that actually calls `window.getPosition()`/`setPosition()` — the
 * same split `platform-overlay-actions.ts` and `content-protection-gate.ts`
 * use, so the one thing worth pinning with a test (the arithmetic) is
 * unit-testable without a live `BrowserWindow`.
 *
 * Each axis steps by 10% of *that axis*: a horizontal move uses 10% of
 * `workAreaSize.width`, a vertical move uses 10% of `workAreaSize.height` —
 * the natural reading of "10% of the work area" applied per direction,
 * there being no single combined-area quantity to take 10% of.
 */
export type MoveDirection = "up" | "down" | "left" | "right";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export function computeOverlayMove(
  direction: MoveDirection,
  current: Point,
  workAreaSize: Size,
): Point {
  const stepX = Math.round(workAreaSize.width * 0.1);
  const stepY = Math.round(workAreaSize.height * 0.1);

  switch (direction) {
    case "up":
      return { x: current.x, y: current.y - stepY };
    case "down":
      return { x: current.x, y: current.y + stepY };
    case "left":
      return { x: current.x - stepX, y: current.y };
    case "right":
      return { x: current.x + stepX, y: current.y };
  }
}
