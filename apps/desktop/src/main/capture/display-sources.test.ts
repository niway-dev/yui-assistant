import { describe, expect, it } from "vitest";
import { matchScreenSource, type ScreenSourceSummary } from "./display-sources";

const SOURCES: ScreenSourceSummary[] = [
  { id: "screen:0:0", name: "Screen 1", display_id: "1" },
  { id: "screen:1:0", name: "Screen 2", display_id: "2" },
];

describe("matchScreenSource", () => {
  it("returns null when there are no sources at all", () => {
    expect(matchScreenSource([], "1")).toBeNull();
    expect(matchScreenSource([], null)).toBeNull();
  });

  it("picks the first source when no preferred display id is given", () => {
    expect(matchScreenSource(SOURCES, null)).toEqual({
      id: "screen:0:0",
      name: "Screen 1",
      displayId: "1",
    });
  });

  it("matches by display_id as a string — the documented Electron trap (`screen`'s id is a number, desktopCapturer's is a string)", () => {
    expect(matchScreenSource(SOURCES, "2")).toEqual({
      id: "screen:1:0",
      name: "Screen 2",
      displayId: "2",
    });
  });

  it("falls back to the first source when the preferred id matches nothing (e.g. a disconnected monitor)", () => {
    expect(matchScreenSource(SOURCES, "999")).toEqual({
      id: "screen:0:0",
      name: "Screen 1",
      displayId: "1",
    });
  });
});
