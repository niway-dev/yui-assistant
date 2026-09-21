import { describe, expect, it } from "vitest";
import { platformOverlayActions } from "./platform-overlay-actions";

describe("platformOverlayActions", () => {
  it("matches the spec's Windows call list exactly, in order", () => {
    expect(platformOverlayActions("win32")).toEqual([
      { call: "setVisibleOnAllWorkspaces", args: [true, { visibleOnFullScreen: true }] },
      { call: "setAlwaysOnTop", args: [true, "screen-saver", 1] },
      { call: "setSkipTaskbar", args: [true] },
    ]);
  });

  it("matches the spec's macOS call list exactly, in order — without transforming the process type at construction", () => {
    expect(platformOverlayActions("darwin")).toEqual([
      { call: "setAlwaysOnTop", args: [true] },
      {
        call: "setVisibleOnAllWorkspaces",
        args: [true, { visibleOnFullScreen: true, skipTransformProcessType: true }],
      },
      { call: "setHiddenInMissionControl", args: [true] },
    ]);
  });

  it("applies the documented macOS/Linux-only subset on Linux, never setSkipTaskbar or setHiddenInMissionControl", () => {
    const actions = platformOverlayActions("linux");

    expect(actions).toEqual([
      { call: "setAlwaysOnTop", args: [true] },
      { call: "setVisibleOnAllWorkspaces", args: [true, { visibleOnFullScreen: true }] },
    ]);
    expect(actions.some((a) => a.call === "setSkipTaskbar")).toBe(false);
    expect(actions.some((a) => a.call === "setHiddenInMissionControl")).toBe(false);
  });

  it("never includes setContentProtection — that call is made separately, immediately after construction", () => {
    for (const platform of ["win32", "darwin", "linux"] as const) {
      expect(
        platformOverlayActions(platform).some((a) => (a.call as string) === "setContentProtection"),
      ).toBe(false);
    }
  });
});
