import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureEngine } from "@renderer/features/capture/capture-engine";
import { installFakeApi } from "@renderer/test/fake-api";
import { useAsk } from "./use-ask";

describe("useAsk", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("starts idle and moves to streaming as soon as ask() is called", async () => {
    installFakeApi({ askEvents: [] });
    const { result } = renderHook(() => useAsk());

    expect(result.current.state.status).toBe("idle");

    act(() => result.current.ask("interview", "What is my salary figure?"));

    expect(result.current.state.status).toBe("streaming");
    expect(result.current.state.text).toBe("");
  });

  it("accumulates text-delta events and resolves to the final text on done", async () => {
    installFakeApi({
      askEvents: [
        { type: "text-delta", text: "The " },
        { type: "text-delta", text: "answer is 42." },
        { type: "done", text: "The answer is 42.", finishReason: "stop" },
      ],
    });
    const { result } = renderHook(() => useAsk());

    act(() => result.current.ask("interview", "What is the answer?"));

    await waitFor(() => expect(result.current.state.status).toBe("done"));
    expect(result.current.state.text).toBe("The answer is 42.");
  });

  it("surfaces a refused event with its reason, without ever reaching 'done'", async () => {
    installFakeApi({
      askEvents: [{ type: "refused", reason: "This profile is marked confidential..." }],
    });
    const { result } = renderHook(() => useAsk());

    act(() => result.current.ask("confidential-meeting", "What did we agree?"));

    await waitFor(() => expect(result.current.state.status).toBe("refused"));
    expect(result.current.state.message).toContain("confidential");
  });

  it("surfaces an error event with its message", async () => {
    installFakeApi({ askEvents: [{ type: "error", message: "provider unavailable" }] });
    const { result } = renderHook(() => useAsk());

    act(() => result.current.ask("interview", "?"));

    await waitFor(() => expect(result.current.state.status).toBe("error"));
    expect(result.current.state.message).toBe("provider unavailable");
  });

  /**
   * `ask:ask` can reject outright — a malformed request, or main throwing
   * before it ever streams. Without a rejection handler the hook stays on
   * `streaming` for good and the panel reads "Asking…" forever, which is
   * exactly what Phase 11's manual session hit.
   */
  it("ends in error when the ask:ask invoke itself rejects, instead of hanging on 'streaming'", async () => {
    installFakeApi({ askEvents: [] });
    vi.spyOn(window.api.ask, "ask").mockRejectedValue(new Error("ask:ask expects a valid request"));
    const { result } = renderHook(() => useAsk());

    act(() => result.current.ask("interview", "?"));

    await waitFor(() => expect(result.current.state.status).toBe("error"));
    expect(result.current.state.message).toContain("ask:ask expects");
  });

  it("records tool-call events so the UI can show a 'searching notes' notice", async () => {
    installFakeApi({
      askEvents: [
        {
          type: "tool-call",
          toolCallId: "abc",
          toolName: "searchProfileNotes",
          input: { query: "salary" },
        },
        {
          type: "tool-result",
          toolCallId: "abc",
          toolName: "searchProfileNotes",
          output: { matches: [] },
        },
        { type: "done", text: "answer", finishReason: "stop" },
      ],
    });
    const { result } = renderHook(() => useAsk());

    act(() => result.current.ask("interview", "?"));

    await waitFor(() => expect(result.current.state.status).toBe("done"));
    expect(result.current.state.toolCalls).toEqual([
      { toolCallId: "abc", toolName: "searchProfileNotes" },
    ]);
  });

  it("ignores a chunk tagged with a different (stale) askId", async () => {
    const state = installFakeApi({ askEvents: [] });
    const { result } = renderHook(() => useAsk());

    act(() => result.current.ask("interview", "first question"));
    await waitFor(() => expect(result.current.state.status).toBe("streaming"));

    act(() =>
      state.emitAskChunk("some-other-stale-ask-id", {
        type: "text-delta",
        text: "should not apply",
      }),
    );

    expect(result.current.state.text).toBe("");
  });

  it("a fresh ask() resets state even if a previous run had errored", async () => {
    installFakeApi({ askEvents: [{ type: "error", message: "first failure" }] });
    const { result } = renderHook(() => useAsk());

    act(() => result.current.ask("interview", "first"));
    await waitFor(() => expect(result.current.state.status).toBe("error"));

    act(() => result.current.ask("interview", "second"));
    expect(result.current.state.status).toBe("streaming");
    expect(result.current.state.message).toBeNull();
  });

  it("sends the capture cutoff frozen at activation with the request", async () => {
    const state = installFakeApi();
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue({
      ...captureEngine.getSnapshot(),
      isRunning: true,
    });
    vi.spyOn(captureEngine, "markCutoff").mockReturnValue({
      atEpochMs: 5,
      lastFrameIndexByChannel: { mic: 3, system: -1 },
    });
    const { result } = renderHook(() => useAsk());

    act(() => result.current.ask("interview", "q"));

    await waitFor(() =>
      expect(state.askCalls[0]?.captureCutoff).toEqual({
        atEpochMs: 5,
        lastFrameIndexByChannel: { mic: 3, system: -1 },
      }),
    );
  });

  it("sends a null capture cutoff when capture is not running", async () => {
    const state = installFakeApi();
    const markCutoff = vi.spyOn(captureEngine, "markCutoff");
    vi.spyOn(captureEngine, "getSnapshot").mockReturnValue({
      ...captureEngine.getSnapshot(),
      isRunning: false,
    });
    const { result } = renderHook(() => useAsk());

    act(() => result.current.ask("interview", "q"));

    await waitFor(() => expect(state.askCalls[0]?.captureCutoff).toBeNull());
    expect(markCutoff).not.toHaveBeenCalled();
  });

  it("enters context-incomplete on that event and resolvePending forwards the decision for the active ask", async () => {
    const state = installFakeApi({
      askEvents: [{ type: "context-incomplete", pendingSegments: 2, reason: "2 pending" }],
    });
    const { result } = renderHook(() => useAsk());

    act(() => result.current.ask("interview", "q"));

    await waitFor(() =>
      expect(result.current.state).toMatchObject({
        status: "context-incomplete",
        pendingSegments: 2,
      }),
    );

    act(() => result.current.resolvePending("proceed"));

    await waitFor(() =>
      expect(state.resolvePendingCalls).toEqual([{ askId: "fake-ask-1", decision: "proceed" }]),
    );
    expect(result.current.state.status).toBe("streaming");
  });
});
