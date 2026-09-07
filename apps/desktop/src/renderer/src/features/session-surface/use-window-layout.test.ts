import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { useWindowLayout } from "./use-window-layout";

/**
 * The session window's layout is renderer state that main *follows* (spec
 * "Sizing"): every change has to reach `sessionWindow.setLayout`, because
 * that call is the only thing that resizes the OS window.
 */
describe("useWindowLayout", () => {
  it("starts collapsed with the panel shown and reports that to main", async () => {
    const state = installFakeApi();

    const { result } = renderHook(() => useWindowLayout());

    expect(result.current.layout).toEqual({ widget: "collapsed", panel: true });
    await waitFor(() => expect(state.layouts).toEqual([{ widget: "collapsed", panel: true }]));
  });

  it("starts from an explicit initial layout when one is given", async () => {
    const state = installFakeApi();

    const { result } = renderHook(() => useWindowLayout({ widget: "expanded", panel: false }));

    expect(result.current.layout).toEqual({ widget: "expanded", panel: false });
    await waitFor(() => expect(state.layouts).toEqual([{ widget: "expanded", panel: false }]));
  });

  it("reports every change to main", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useWindowLayout());
    await waitFor(() => expect(state.layouts).toHaveLength(1));

    act(() => result.current.toggleWidget());
    await waitFor(() => expect(state.layouts.at(-1)).toEqual({ widget: "expanded", panel: true }));

    act(() => result.current.setPanel(false));
    await waitFor(() => expect(state.layouts.at(-1)).toEqual({ widget: "expanded", panel: false }));

    act(() => result.current.setWidget("collapsed"));
    await waitFor(() =>
      expect(state.layouts.at(-1)).toEqual({ widget: "collapsed", panel: false }),
    );

    act(() => result.current.togglePanel());
    await waitFor(() => expect(state.layouts.at(-1)).toEqual({ widget: "collapsed", panel: true }));
  });

  it("follows main's toggle-panel shortcut", async () => {
    const state = installFakeApi();
    const { result } = renderHook(() => useWindowLayout());
    await waitFor(() => expect(state.layouts).toHaveLength(1));

    act(() => state.emitTogglePanel());
    expect(result.current.layout.panel).toBe(false);
    await waitFor(() =>
      expect(state.layouts.at(-1)).toEqual({ widget: "collapsed", panel: false }),
    );

    act(() => state.emitTogglePanel());
    expect(result.current.layout.panel).toBe(true);
  });

  it("stops following the shortcut once unmounted", async () => {
    const state = installFakeApi();
    const { result, unmount } = renderHook(() => useWindowLayout());
    await waitFor(() => expect(state.layouts).toHaveLength(1));

    unmount();
    act(() => state.emitTogglePanel());

    expect(result.current.layout.panel).toBe(true);
    expect(state.layouts).toHaveLength(1);
  });
});
