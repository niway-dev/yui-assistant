import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { usePanelTab } from "./use-panel-tab";

describe("usePanelTab", () => {
  it("reads the panel's tab once, then follows main's broadcast", async () => {
    const state = installFakeApi({ panelTab: "recaps" });

    const { result } = renderHook(() => usePanelTab());
    await waitFor(() => expect(result.current).toBe("recaps"));

    act(() => state.emitPanelTab("checklist"));
    expect(result.current).toBe("checklist");
  });
});
