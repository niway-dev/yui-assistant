import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { useAskWidgetStatus } from "./use-ask-widget-status";

/**
 * This hook's whole job is folding the same `ask:chunk` broadcast every
 * window already receives (`ask.ipc.ts`'s `broadcastChunk`) into the coarse
 * "what should Yui's dot say" question — no session, no capture, nothing
 * else in the tree, so `renderHook` with no wrapper is enough.
 */
describe("useAskWidgetStatus", () => {
  it("starts idle", () => {
    installFakeApi({});
    const { result } = renderHook(() => useAskWidgetStatus("s1"));

    expect(result.current.status).toBe("idle");
  });

  it.each([
    { type: "text-delta", text: "Hi" },
    { type: "tool-call", toolCallId: "t1", toolName: "search", input: {} },
    { type: "tool-result", toolCallId: "t1", toolName: "search", output: {} },
    { type: "context-incomplete", pendingSegments: 2, reason: "still transcribing" },
  ] as const)("reads '$type' as answering", (event) => {
    const state = installFakeApi({});
    const { result } = renderHook(() => useAskWidgetStatus("s1"));

    act(() => state.emitAskChunk("ask-1", event));

    expect(result.current.status).toBe("answering");
  });

  it("reads 'done' as ready, and keeps it until clearReady is called", () => {
    const state = installFakeApi({});
    const { result } = renderHook(() => useAskWidgetStatus("s1"));

    act(() =>
      state.emitAskChunk("ask-1", {
        type: "done",
        model: "gemini-2.5-flash",
        text: "42",
        finishReason: "stop",
      }),
    );
    expect(result.current.status).toBe("ready");

    // Sticky: nothing but `clearReady` moves it off `ready`.
    expect(result.current.status).toBe("ready");

    act(() => result.current.clearReady());
    expect(result.current.status).toBe("idle");
  });

  it.each([
    { type: "error", message: "boom" },
    { type: "refused", reason: "confidential" },
  ] as const)("reads '$type' as error", (event) => {
    const state = installFakeApi({});
    const { result } = renderHook(() => useAskWidgetStatus("s1"));

    act(() => state.emitAskChunk("ask-1", event));

    expect(result.current.status).toBe("error");
  });

  it("reads 'cancelled' as idle", () => {
    const state = installFakeApi({});
    const { result } = renderHook(() => useAskWidgetStatus("s1"));

    act(() => state.emitAskChunk("ask-1", { type: "text-delta", text: "Hi" }));
    expect(result.current.status).toBe("answering");

    act(() => state.emitAskChunk("ask-1", { type: "cancelled" }));
    expect(result.current.status).toBe("idle");
  });

  /** `clearReady` is a no-op unless the status is actually `ready` — an error must not be dismissed by it. */
  it("leaves a non-ready status alone when clearReady is called", () => {
    const state = installFakeApi({});
    const { result } = renderHook(() => useAskWidgetStatus("s1"));

    act(() => state.emitAskChunk("ask-1", { type: "error", message: "boom" }));
    act(() => result.current.clearReady());

    expect(result.current.status).toBe("error");
  });

  /** A status left from a previous session is not a real answer about this one. */
  it("resets to idle when the session id changes", () => {
    const state = installFakeApi({});
    const { result, rerender } = renderHook(({ sessionId }) => useAskWidgetStatus(sessionId), {
      initialProps: { sessionId: "s1" as string | null },
    });

    act(() =>
      state.emitAskChunk("ask-1", {
        type: "done",
        model: "gemini-2.5-flash",
        text: "42",
        finishReason: "stop",
      }),
    );
    expect(result.current.status).toBe("ready");

    rerender({ sessionId: "s2" });

    expect(result.current.status).toBe("idle");
  });

  /** Spec F16: a late `cancelled` from a previous run must not reset the one being answered. */
  it("ignores a late terminal from a previous askId while another run is answering", () => {
    const state = installFakeApi({});
    const { result } = renderHook(() => useAskWidgetStatus("s1"));

    act(() => state.emitAskChunk("ask-1", { type: "text-delta", text: "Hi" }));
    act(() => state.emitAskChunk("ask-2", { type: "text-delta", text: "Second" }));
    act(() => state.emitAskChunk("ask-1", { type: "cancelled" }));

    expect(result.current.status).toBe("answering");
  });

  it("still follows a new run whose first event is its terminal", () => {
    const state = installFakeApi({});
    const { result } = renderHook(() => useAskWidgetStatus("s1"));

    act(() =>
      state.emitAskChunk("ask-1", {
        type: "done",
        model: "gemini-2.5-flash",
        text: "42",
        finishReason: "stop",
      }),
    );
    act(() => state.emitAskChunk("ask-2", { type: "error", message: "boom" }));

    expect(result.current.status).toBe("error");
  });
});
