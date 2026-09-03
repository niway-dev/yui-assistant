import { describe, expect, it } from "vitest";
import { computeOverlayMove } from "./overlay-move";

const WORK_AREA = { width: 1920, height: 1080 };

describe("computeOverlayMove", () => {
  it("moves up by 10% of the work area height", () => {
    expect(computeOverlayMove("up", { x: 100, y: 200 }, WORK_AREA)).toEqual({ x: 100, y: 92 });
  });

  it("moves down by 10% of the work area height", () => {
    expect(computeOverlayMove("down", { x: 100, y: 200 }, WORK_AREA)).toEqual({ x: 100, y: 308 });
  });

  it("moves left by 10% of the work area width", () => {
    expect(computeOverlayMove("left", { x: 500, y: 200 }, WORK_AREA)).toEqual({ x: 308, y: 200 });
  });

  it("moves right by 10% of the work area width", () => {
    expect(computeOverlayMove("right", { x: 500, y: 200 }, WORK_AREA)).toEqual({ x: 692, y: 200 });
  });

  it("only changes the axis the direction affects", () => {
    expect(computeOverlayMove("up", { x: 50, y: 50 }, WORK_AREA).x).toBe(50);
    expect(computeOverlayMove("left", { x: 50, y: 50 }, WORK_AREA).y).toBe(50);
  });

  it("rounds a fractional 10% step to the nearest pixel", () => {
    expect(computeOverlayMove("right", { x: 0, y: 0 }, { width: 1921, height: 1081 })).toEqual({
      x: 192,
      y: 0,
    });
  });
});
