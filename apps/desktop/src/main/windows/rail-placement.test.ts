import { describe, expect, it } from "vitest";
import {
  DEFAULT_RAIL_PLACEMENT,
  isProgrammaticMove,
  nearestSide,
  nudgePlacement,
  pickDisplay,
  placementFor,
  POPOVER_GAP,
  POPOVER_WIDTH,
  popoverBounds,
  RAIL_MIN_HEIGHT,
  remember,
  resolveActiveDisplay,
  resolveRailBounds,
  sanitizeRailMemory,
  snapRail,
  type DisplayInfo,
} from "./rail-placement";

const WORK = { x: 0, y: 25, width: 1440, height: 875 };
const MAIN: DisplayInfo = { id: "1", workArea: WORK };
const RIGHT_OF_MAIN: DisplayInfo = {
  id: "2",
  workArea: { x: 1440, y: 0, width: 1920, height: 1080 },
};

describe("resolveRailBounds", () => {
  it("sits flush to the right edge, 70px below the work area's top by default", () => {
    expect(resolveRailBounds(WORK, DEFAULT_RAIL_PLACEMENT, { width: 280, height: 500 })).toEqual({
      x: 1160,
      y: 95,
      width: 280,
      height: 500,
    });
  });

  it("sits flush to the left edge", () => {
    expect(resolveRailBounds(WORK, { side: "left", y: 70 }, { width: 60, height: 400 })).toEqual({
      x: 0,
      y: 95,
      width: 60,
      height: 400,
    });
  });

  it("honours the work area's own origin on a second display", () => {
    const bounds = resolveRailBounds(
      RIGHT_OF_MAIN.workArea,
      { side: "right", y: 0 },
      { width: 60, height: 300 },
    );
    expect(bounds).toEqual({ x: 1440 + 1920 - 60, y: 0, width: 60, height: 300 });
  });

  /** Design: maxHeight = H - top - 16, so the rail scrolls instead of reaching the Dock. */
  it("caps the height to the room under its top", () => {
    const bounds = resolveRailBounds(WORK, DEFAULT_RAIL_PLACEMENT, { width: 280, height: 2000 });
    expect(bounds.height).toBe(875 - 70 - 16);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(WORK.y + WORK.height);
  });

  it("moves up rather than hang off the bottom when the person left it low", () => {
    const bounds = resolveRailBounds(WORK, { side: "right", y: 800 }, { width: 280, height: 300 });
    expect(bounds.height).toBe(300);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(WORK.y + WORK.height);
  });

  it("never squeezes below the minimum height while the work area has room for it", () => {
    const bounds = resolveRailBounds(WORK, { side: "right", y: 860 }, { width: 280, height: 600 });
    expect(bounds.height).toBeGreaterThanOrEqual(RAIL_MIN_HEIGHT);
  });

  it("never taller than the work area itself", () => {
    const short = { x: 0, y: 0, width: 1024, height: 100 };
    expect(
      resolveRailBounds(short, DEFAULT_RAIL_PLACEMENT, { width: 280, height: 600 }).height,
    ).toBeLessThanOrEqual(100);
  });
});

describe("nearestSide", () => {
  it("is the side the window's centre is on", () => {
    expect(nearestSide({ x: 100, y: 0, width: 280, height: 400 }, WORK)).toBe("left");
    expect(nearestSide({ x: 900, y: 0, width: 280, height: 400 }, WORK)).toBe("right");
  });
});

describe("pickDisplay", () => {
  it("is the display the window overlaps most", () => {
    const bounds = { x: 1400, y: 100, width: 280, height: 400 }; // 40px on main, 240px on the second
    expect(pickDisplay(bounds, [MAIN, RIGHT_OF_MAIN])?.id).toBe("2");
  });

  it("falls back to the nearest display when it overlaps none", () => {
    const bounds = { x: 5000, y: 100, width: 280, height: 400 };
    expect(pickDisplay(bounds, [MAIN, RIGHT_OF_MAIN])?.id).toBe("2");
  });

  it("is null with no displays", () => {
    expect(pickDisplay({ x: 0, y: 0, width: 1, height: 1 }, [])).toBeNull();
  });
});

describe("snapRail", () => {
  it("seats a rail dropped near the left of its display on the left edge, keeping its y", () => {
    const result = snapRail({ x: 220, y: 325, width: 280, height: 400 }, [MAIN, RIGHT_OF_MAIN]);
    expect(result).toEqual({ displayId: "1", placement: { side: "left", y: 300 } });
  });

  it("seats a rail dropped on the second display on that display's edge", () => {
    const result = snapRail({ x: 3000, y: 200, width: 280, height: 400 }, [MAIN, RIGHT_OF_MAIN]);
    expect(result).toEqual({ displayId: "2", placement: { side: "right", y: 200 } });
  });

  it("clamps a y dropped above or below the work area back inside it", () => {
    expect(snapRail({ x: 0, y: -50, width: 60, height: 300 }, [MAIN])?.placement.y).toBe(0);
    expect(snapRail({ x: 0, y: 2000, width: 60, height: 300 }, [MAIN])?.placement.y).toBe(
      875 - 300,
    );
  });

  it("answers nothing when there is no display to seat it on", () => {
    expect(snapRail({ x: 0, y: 0, width: 60, height: 300 }, [])).toBeNull();
  });
});

describe("resolveActiveDisplay", () => {
  it("is the display the person put the rail on", () => {
    expect(resolveActiveDisplay("2", [MAIN, RIGHT_OF_MAIN], "1")?.id).toBe("2");
  });

  it("is the primary while that display is unplugged", () => {
    expect(resolveActiveDisplay("2", [MAIN], "1")?.id).toBe("1");
  });

  it("is the primary on first launch, when nothing has been chosen", () => {
    expect(resolveActiveDisplay(null, [MAIN, RIGHT_OF_MAIN], "1")?.id).toBe("1");
  });
});

describe("nudgePlacement", () => {
  const work = { x: 0, y: 0, width: 1000, height: 1000 };

  it("left and right switch edge", () => {
    expect(nudgePlacement("left", { side: "right", y: 70 }, work, 400)).toEqual({
      side: "left",
      y: 70,
    });
    expect(nudgePlacement("right", { side: "left", y: 70 }, work, 400)).toEqual({
      side: "right",
      y: 70,
    });
  });

  it("up and down move by 10% of the work area, inside it", () => {
    expect(nudgePlacement("down", { side: "left", y: 70 }, work, 400).y).toBe(170);
    expect(nudgePlacement("up", { side: "left", y: 170 }, work, 400).y).toBe(70);
    expect(nudgePlacement("up", { side: "left", y: 30 }, work, 400).y).toBe(0);
    expect(nudgePlacement("down", { side: "left", y: 550 }, work, 400).y).toBe(600);
  });
});

describe("per-display memory", () => {
  it("remembers a placement per display and marks the last as home", () => {
    let memory = sanitizeRailMemory(undefined);
    memory = remember(memory, "1", { side: "left", y: 120 });
    memory = remember(memory, "2", { side: "right", y: 300 });

    expect(memory.active).toBe("2");
    expect(placementFor(memory, "1")).toEqual({ side: "left", y: 120 });
    expect(placementFor(memory, "2")).toEqual({ side: "right", y: 300 });
  });

  it("gives a display it has never seen the default", () => {
    expect(placementFor(sanitizeRailMemory({}), "9")).toEqual(DEFAULT_RAIL_PLACEMENT);
  });

  it("sanitises hand-edited or corrupt data instead of trusting it", () => {
    const memory = sanitizeRailMemory({
      active: 7,
      placements: {
        "1": { side: "left", y: 12.6 },
        "2": { side: "top", y: 5 },
        "3": { side: "right", y: "x" },
        "4": { side: "right", y: -40 },
        "5": null,
      },
    });
    expect(memory).toEqual({
      active: null,
      placements: { "1": { side: "left", y: 13 }, "4": { side: "right", y: 0 } },
    });
  });

  it("survives a value that is not an object at all", () => {
    expect(sanitizeRailMemory("nope")).toEqual({ active: null, placements: {} });
  });
});

describe("isProgrammaticMove", () => {
  it("is the person's when main asked for nothing", () => {
    expect(isProgrammaticMove({ x: 10, y: 10 }, null, 0)).toBe(false);
  });

  it("is main's own echo at the position it asked for", () => {
    expect(isProgrammaticMove({ x: 10, y: 20 }, { x: 10, y: 20 }, 5000)).toBe(true);
  });

  it("is main's own inside the grace period right after the call", () => {
    expect(isProgrammaticMove({ x: 12, y: 20 }, { x: 10, y: 20 }, 50)).toBe(true);
  });

  it("is the person's anywhere else, once the grace period has passed", () => {
    expect(isProgrammaticMove({ x: 400, y: 300 }, { x: 10, y: 20 }, 1000)).toBe(false);
  });
});

describe("popoverBounds", () => {
  const WORK_AREA = { x: 0, y: 25, width: 1920, height: 1055 };

  it("pins the popover's size to the design's", () => {
    expect(POPOVER_WIDTH).toBe(316);
    expect(POPOVER_GAP).toBe(10);
  });

  it("goes left of a right-edge rail, 10px away, with its top on the trigger's top", () => {
    const rail = { x: 1640, y: 95, width: 280, height: 620 };
    const anchor = { x: 1652, y: 440, width: 256, height: 48 };
    expect(popoverBounds(rail, "right", anchor, WORK_AREA, 280)).toEqual({
      x: 1640 - 10 - 316,
      y: 440,
      width: 316,
      height: 280,
    });
  });

  it("goes right of a left-edge rail", () => {
    const rail = { x: 0, y: 95, width: 280, height: 620 };
    const anchor = { x: 12, y: 440, width: 256, height: 48 };
    expect(popoverBounds(rail, "left", anchor, WORK_AREA, 280)).toEqual({
      x: 280 + 10,
      y: 440,
      width: 316,
      height: 280,
    });
  });

  it("is lifted back inside the work area when the trigger is near the bottom", () => {
    const rail = { x: 1640, y: 95, width: 280, height: 900 };
    const anchor = { x: 1652, y: 900, width: 256, height: 48 };
    const bounds = popoverBounds(rail, "right", anchor, WORK_AREA, 300);
    expect(bounds.y + bounds.height).toBe(WORK_AREA.y + WORK_AREA.height);
    expect(bounds.y).toBe(780);
  });

  it("never rises above the top of the work area", () => {
    const rail = { x: 1640, y: 0, width: 280, height: 400 };
    const anchor = { x: 1652, y: 5, width: 256, height: 48 };
    expect(popoverBounds(rail, "right", anchor, WORK_AREA, 200).y).toBe(25);
  });

  it("is capped to the work area's height when its content is taller", () => {
    const rail = { x: 1640, y: 95, width: 280, height: 620 };
    const anchor = { x: 1652, y: 440, width: 256, height: 48 };
    const bounds = popoverBounds(rail, "right", anchor, WORK_AREA, 5000);
    expect(bounds.height).toBe(WORK_AREA.height);
    expect(bounds.y).toBe(WORK_AREA.y);
  });

  it("stays inside the work area horizontally on a screen too narrow to clear the rail", () => {
    const narrow = { x: 0, y: 0, width: 500, height: 800 };
    const rail = { x: 220, y: 70, width: 280, height: 600 };
    const bounds = popoverBounds(
      rail,
      "right",
      { x: 232, y: 300, width: 256, height: 48 },
      narrow,
      200,
    );
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(500);
  });

  it("honours a second display's own origin", () => {
    const second = { x: 1920, y: 0, width: 1920, height: 1080 };
    const rail = { x: 1920, y: 70, width: 280, height: 600 };
    const bounds = popoverBounds(
      rail,
      "left",
      { x: 1932, y: 300, width: 256, height: 48 },
      second,
      200,
    );
    expect(bounds.x).toBe(1920 + 280 + 10);
  });
});
