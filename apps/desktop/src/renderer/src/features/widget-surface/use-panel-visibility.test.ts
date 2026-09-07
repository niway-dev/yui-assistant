import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { usePanelVisibility } from "./use-panel-visibility";

/**
 * The widget's window cannot see the panel's window, so this is entirely a
 * question of following main honestly (spec "The widget's controls").
 */
describe("usePanelVisibility", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("seeds from main's current answer", async () => {
    installFakeApi({ panelVisible: true });

    const { result } = renderHook(() => usePanelVisibility());

    await waitFor(() => expect(result.current).toBe(true));
  });

  it("follows every change main broadcasts", async () => {
    const state = installFakeApi({ panelVisible: true });
    const { result } = renderHook(() => usePanelVisibility());
    await waitFor(() => expect(result.current).toBe(true));

    act(() => state.emitPanelVisibility(false));
    expect(result.current).toBe(false);

    act(() => state.emitPanelVisibility(true));
    expect(result.current).toBe(true);
  });

  /**
   * The `broadcastSeen` guard, and the race it exists for: `isVisible()` is an
   * IPC round trip, and a session can start inside it. The panel window's own
   * `show` then broadcasts `true` before the seed's older `false` comes back,
   * and a seed that still applied would leave the widget's toggle offering to
   * show a panel that is already on screen — until something else happened to
   * change it.
   */
  it("keeps a broadcast that landed before the seed, rather than reverting to the older answer", async () => {
    const state = installFakeApi({ panelVisible: false });
    let releaseSeed = (): void => {};
    vi.spyOn(window.api.panel, "isVisible").mockReturnValue(
      new Promise<boolean>((resolve) => {
        releaseSeed = () => resolve(false);
      }),
    );

    const { result } = renderHook(() => usePanelVisibility());

    // The session starts while the seed is still in flight.
    act(() => state.emitPanelVisibility(true));
    expect(result.current).toBe(true);

    await act(async () => {
      releaseSeed();
      await Promise.resolve();
    });

    expect(result.current).toBe(true);
  });

  it("stops following once unmounted", async () => {
    const state = installFakeApi({ panelVisible: true });
    const { result, unmount } = renderHook(() => usePanelVisibility());
    await waitFor(() => expect(result.current).toBe(true));

    unmount();
    act(() => state.emitPanelVisibility(false));

    expect(result.current).toBe(true);
  });
});
