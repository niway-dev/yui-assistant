import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RAIL_SWAP } from "@shared/rail-swap";
import type { WidgetState } from "@shared/types";
import { useShownRailState } from "./use-shown-rail-state";

describe("useShownRailState", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const render = (initial: WidgetState) =>
    renderHook(({ state }) => useShownRailState(state), { initialProps: { state: initial } });

  it("keeps drawing the expanded rail while it slides out, so a slim rail never floats in the wide window", () => {
    const { result, rerender } = render("expanded");
    rerender({ state: "collapsed" });
    expect(result.current).toBe("expanded");

    act(() => vi.advanceTimersByTime(RAIL_SWAP.outMs - 1));
    expect(result.current).toBe("expanded");
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe("collapsed");
  });

  it("does the same on the way out of slim", () => {
    const { result, rerender } = render("collapsed");
    rerender({ state: "expanded" });
    expect(result.current).toBe("collapsed");
    act(() => vi.advanceTimersByTime(RAIL_SWAP.outMs));
    expect(result.current).toBe("expanded");
  });

  it("draws the first state at once", () => {
    expect(render("expanded").result.current).toBe("expanded");
  });

  it("switches at once with no delay", () => {
    const { result, rerender } = renderHook(({ state }) => useShownRailState(state, 0), {
      initialProps: { state: "expanded" as WidgetState },
    });
    rerender({ state: "collapsed" });
    expect(result.current).toBe("collapsed");
  });
});
