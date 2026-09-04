import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { useAsk } from "./use-ask";

describe("useAsk", () => {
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
});
