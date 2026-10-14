import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { useWindowLayout } from "./use-window-layout";

/**
 * The widget window's state is renderer state that main *follows* (spec
 * "Position, size and persistence"): every change has to reach
 * `sessionWindow.setLayout`, because that call is the only thing that resizes
 * the OS window.
 */
describe("useWindowLayout", () => {
  it("starts collapsed and reports that to main", async () => {
    const state = installFakeApi();

    const { result } = renderHook(() => useWindowLayout());

    expect(result.current.layout).toEqual({ widget: "collapsed" });
    await waitFor(() => expect(state.layouts).toEqual([{ widget: "collapsed" }]));
  });

  it("starts from an explicit initial layout when one is given", async () => {
    const state = installFakeApi();

    const { result } = renderHook(() => useWindowLayout({ widget: "expanded" }));

    expect(result.current.layout).toEqual({ widget: "expanded" });
    await waitFor(() => expect(state.layouts).toEqual([{ widget: "expanded" }]));
  });

  it("reports every change to main", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useWindowLayout());
    await waitFor(() => expect(state.layouts).toHaveLength(1));

    act(() => result.current.toggleWidget());
    await waitFor(() => expect(state.layouts.at(-1)).toEqual({ widget: "expanded" }));

    act(() => result.current.setWidget("collapsed"));
    await waitFor(() => expect(state.layouts.at(-1)).toEqual({ widget: "collapsed" }));
  });

  it("reports nothing when the state it is set to is the state it is already in", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useWindowLayout());
    await waitFor(() => expect(state.layouts).toHaveLength(1));

    act(() => result.current.setWidget("collapsed"));

    expect(state.layouts).toHaveLength(1);
  });

  it("reports the measured content height, in either state, and only when it changed", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useWindowLayout());
    await waitFor(() => expect(state.layouts).toHaveLength(1));

    act(() => result.current.reportContentHeight(388.4));
    await waitFor(() =>
      expect(state.layouts.at(-1)).toEqual({ widget: "collapsed", contentHeight: 388 }),
    );
    const reported = state.layouts.length;

    act(() => result.current.reportContentHeight(388));
    expect(state.layouts).toHaveLength(reported);
  });

  it("drops the measurement when the state changes, so one state's height never sizes the other", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useWindowLayout());
    act(() => result.current.reportContentHeight(388));
    await waitFor(() =>
      expect(state.layouts.at(-1)).toEqual({ widget: "collapsed", contentHeight: 388 }),
    );

    act(() => result.current.toggleWidget());

    await waitFor(() => expect(state.layouts.at(-1)).toEqual({ widget: "expanded" }));
  });
});
