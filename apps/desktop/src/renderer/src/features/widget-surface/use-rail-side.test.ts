import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { useRailSide } from "./use-rail-side";

describe("useRailSide", () => {
  it("reads main's edge once, then follows its broadcast", async () => {
    const state = installFakeApi({ railSide: "left" });

    const { result } = renderHook(() => useRailSide());
    await waitFor(() => expect(result.current).toBe("left"));

    act(() => state.emitRailSide("right"));
    expect(result.current).toBe("right");
  });
});
