import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { LevelBars, levelBarHeights } from "./level-bars";

describe("levelBarHeights", () => {
  it("keeps a flat floor while the channel is not live, whatever the stale level says", () => {
    expect(levelBarHeights(4, 0.9, false)).toEqual([2, 2, 2, 2]);
  });

  it("scales a fixed silhouette by the level", () => {
    expect(levelBarHeights(4, 1, true)).toEqual([8, 14, 11, 13]);
    expect(levelBarHeights(4, 0, true)).toEqual([2, 2, 2, 2]);
  });

  it("clamps a level outside 0..1", () => {
    expect(levelBarHeights(2, 5, true)).toEqual([8, 14]);
    expect(levelBarHeights(2, -1, true)).toEqual([2, 2]);
  });
});

describe("LevelBars", () => {
  it("is a meter with the level as a percentage while live", () => {
    installFakeApi();
    renderWithProviders(<LevelBars count={4} level={0.5} live label="Input level" />);
    const meter = screen.getByRole("meter", { name: "Input level" });
    expect(meter).toHaveAttribute("aria-valuenow", "50");
    expect(meter.children).toHaveLength(4);
  });

  it("reads zero while not live", () => {
    installFakeApi();
    renderWithProviders(<LevelBars count={5} level={0.9} live={false} label="Input level" />);
    expect(screen.getByRole("meter", { name: "Input level" })).toHaveAttribute(
      "aria-valuenow",
      "0",
    );
  });
});
