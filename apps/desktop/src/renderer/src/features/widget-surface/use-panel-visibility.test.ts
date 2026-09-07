import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { usePanelVisibility } from "./use-panel-visibility";

/**
 * The widget's window cannot see the panel's window, so this is entirely a
 * question of following main honestly (spec "The widget's controls").
 */
describe("usePanelVisibility", () => {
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

  it("stops following once unmounted", async () => {
    const state = installFakeApi({ panelVisible: true });
    const { result, unmount } = renderHook(() => usePanelVisibility());
    await waitFor(() => expect(result.current).toBe(true));

    unmount();
    act(() => state.emitPanelVisibility(false));

    expect(result.current).toBe(true);
  });
});
