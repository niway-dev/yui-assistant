import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_RAIL_PLACEMENT } from "./rail-placement";
import { RailPlacementStore } from "./rail-placement-store";

describe("RailPlacementStore", () => {
  let filePath: string;

  beforeEach(() => {
    filePath = join(mkdtempSync(join(tmpdir(), "rail-placement-")), "rail-placement.json");
  });

  it("starts empty: no home display, the default placement everywhere", () => {
    const store = new RailPlacementStore(filePath);
    expect(store.get().active).toBeNull();
    expect(store.placementFor("1")).toEqual(DEFAULT_RAIL_PLACEMENT);
  });

  it("remembers each display's placement across a reload", () => {
    const store = new RailPlacementStore(filePath);
    store.remember("1", { side: "left", y: 120 });
    store.remember("2", { side: "right", y: 300 });

    const reloaded = new RailPlacementStore(filePath);
    expect(reloaded.get().active).toBe("2");
    expect(reloaded.placementFor("1")).toEqual({ side: "left", y: 120 });
    expect(reloaded.placementFor("2")).toEqual({ side: "right", y: 300 });
  });

  it("recovers from a corrupt file", () => {
    writeFileSync(filePath, "{not json");
    expect(new RailPlacementStore(filePath).get()).toEqual({ active: null, placements: {} });
  });
});
