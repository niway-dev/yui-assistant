import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { useCaptureFailures } from "./use-capture-failures";

const MIC_DOWN = [{ channel: "mic" as const, message: "Permission denied by system" }];

/**
 * This hook's whole job is holding the latest `capture:failure-changed`
 * broadcast for one session — no capture engine, nothing else in the tree,
 * so `renderHook` with no wrapper is enough.
 */
describe("useCaptureFailures", () => {
  it("starts with no failures", () => {
    installFakeApi({});
    const { result } = renderHook(() => useCaptureFailures("s1"));

    expect(result.current).toEqual([]);
  });

  it("holds the failures main broadcast, and clears them when capture recovers", () => {
    const state = installFakeApi({});
    const { result } = renderHook(() => useCaptureFailures("s1"));

    act(() => state.emitCaptureFailure({ sessionId: "s1", failures: MIC_DOWN }));
    expect(result.current).toEqual(MIC_DOWN);

    act(() => state.emitCaptureFailure({ sessionId: "s1", failures: [] }));
    expect(result.current).toEqual([]);
  });

  it("ignores an event for another session", () => {
    const state = installFakeApi({});
    const { result } = renderHook(() => useCaptureFailures("s1"));

    act(() => state.emitCaptureFailure({ sessionId: "s2", failures: MIC_DOWN }));

    expect(result.current).toEqual([]);
  });

  /** A failure left over from the previous session is not a fact about this one. */
  it("resets when the session id changes", () => {
    const state = installFakeApi({});
    const { result, rerender } = renderHook(({ sessionId }) => useCaptureFailures(sessionId), {
      initialProps: { sessionId: "s1" as string | null },
    });

    act(() => state.emitCaptureFailure({ sessionId: "s1", failures: MIC_DOWN }));
    expect(result.current).toEqual(MIC_DOWN);

    rerender({ sessionId: "s2" });
    expect(result.current).toEqual([]);

    rerender({ sessionId: null });
    act(() => state.emitCaptureFailure({ sessionId: "s1", failures: MIC_DOWN }));
    expect(result.current).toEqual([]);
  });
});
