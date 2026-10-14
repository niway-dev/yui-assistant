import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { MIN_WINDOW_SIZE, OverlayWindowStateStore } from "./overlay-window-state";

describe("OverlayWindowStateStore", () => {
  let filePath: string;

  beforeEach(() => {
    filePath = join(mkdtempSync(join(tmpdir(), "desktop-overlay-state-")), "overlay-window.json");
  });

  it("starts from defaults when no file exists", () => {
    expect(new OverlayWindowStateStore(filePath).get()).toEqual({ width: 420, height: 640 });
  });

  it("persists an update and reloads it in a new instance", () => {
    new OverlayWindowStateStore(filePath).update({ width: 500, height: 700, x: 100, y: 50 });

    expect(new OverlayWindowStateStore(filePath).get()).toEqual({
      width: 500,
      height: 700,
      x: 100,
      y: 50,
    });
  });

  it("enforces the MIN_WINDOW_SIZE floor on width and height", () => {
    const store = new OverlayWindowStateStore(filePath);

    expect(store.update({ width: 10, height: 10 })).toEqual({
      width: MIN_WINDOW_SIZE.width,
      height: MIN_WINDOW_SIZE.height,
    });
  });

  it("falls back to defaults when the file is corrupt rather than throwing", () => {
    writeFileSync(filePath, "{ not json");

    expect(new OverlayWindowStateStore(filePath).get()).toEqual({ width: 420, height: 640 });
  });

  it("repairs a non-numeric field while keeping the rest", () => {
    writeFileSync(filePath, JSON.stringify({ width: "huge", height: 500, x: 10, y: 20 }));

    expect(new OverlayWindowStateStore(filePath).get()).toEqual({
      width: 420,
      height: 500,
      x: 10,
      y: 20,
    });
  });

  it("omits x/y rather than defaulting them to 0, so Electron centers a first-ever launch", () => {
    expect(new OverlayWindowStateStore(filePath).get()).not.toHaveProperty("x");
    expect(new OverlayWindowStateStore(filePath).get()).not.toHaveProperty("y");
  });

  it("hands out copies, so a caller cannot mutate the cache", () => {
    const store = new OverlayWindowStateStore(filePath);
    store.get().width = 9999;

    expect(store.get().width).toBe(420);
  });

  it("writes valid JSON to disk", () => {
    new OverlayWindowStateStore(filePath).update({ width: 480, height: 600 });

    expect(JSON.parse(readFileSync(filePath, "utf8"))).toEqual({ width: 480, height: 600 });
  });

  it("uses the given defaults when no file exists", () => {
    const store = new OverlayWindowStateStore(filePath, { width: 1100, height: 760 });

    expect(store.get()).toEqual({ width: 1100, height: 760 });
  });

  it("still enforces MIN_WINDOW_SIZE with custom defaults", () => {
    const store = new OverlayWindowStateStore(filePath, { width: 1100, height: 760 });

    expect(store.update({ width: 10, height: 10 })).toEqual({
      width: MIN_WINDOW_SIZE.width,
      height: MIN_WINDOW_SIZE.height,
    });
  });

  it("keeps the panel's moved flag across a reload, and drops anything that is not literally true", () => {
    const store = new OverlayWindowStateStore(filePath);
    store.update({ width: 500, height: 700, x: 1, y: 2, moved: true });
    expect(new OverlayWindowStateStore(filePath).get().moved).toBe(true);

    writeFileSync(filePath, JSON.stringify({ width: 500, height: 700, moved: "yes" }));
    expect(new OverlayWindowStateStore(filePath).get()).not.toHaveProperty("moved");
  });
});
