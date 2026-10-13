import { describe, expect, it } from "vitest";
import {
  collectProviderResponse,
  ProviderCancelledError,
  isDoneEvent,
  isErrorEvent,
  isTextDeltaEvent,
  isToolCallEvent,
  isToolResultEvent,
  type ProviderStreamEvent,
} from "./provider-port";

async function* fromArray<T>(items: T[]): AsyncIterable<T> {
  for (const item of items) yield item;
}

describe("provider-port", () => {
  describe("type guards", () => {
    it("each guard narrows exactly its own event kind and no other", () => {
      const events: ProviderStreamEvent[] = [
        { type: "text-delta", text: "hi" },
        {
          type: "tool-call",
          toolCallId: "1",
          toolName: "searchProfileNotes",
          input: { query: "x" },
        },
        {
          type: "tool-result",
          toolCallId: "1",
          toolName: "searchProfileNotes",
          output: { matches: [] },
        },
        { type: "done", model: "test-model", text: "hi", finishReason: "stop" },
        { type: "error", message: "boom" },
      ];

      expect(events.filter(isTextDeltaEvent)).toHaveLength(1);
      expect(events.filter(isToolCallEvent)).toHaveLength(1);
      expect(events.filter(isToolResultEvent)).toHaveLength(1);
      expect(events.filter(isDoneEvent)).toHaveLength(1);
      expect(events.filter(isErrorEvent)).toHaveLength(1);
    });
  });

  describe("collectProviderResponse", () => {
    it("accumulates text deltas and tool calls/results, resolving on the done event", async () => {
      const events: ProviderStreamEvent[] = [
        { type: "text-delta", text: "The " },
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
          output: { matches: [{ filename: "cv.md", snippet: "..." }] },
        },
        { type: "text-delta", text: "note says " },
        { type: "text-delta", text: "$120k." },
        { type: "done", model: "test-model", text: "The note says $120k.", finishReason: "stop" },
      ];

      const result = await collectProviderResponse(fromArray(events));

      expect(result.text).toBe("The note says $120k.");
      expect(result.finishReason).toBe("stop");
      expect(result.toolCalls).toEqual([
        { toolCallId: "abc", toolName: "searchProfileNotes", input: { query: "salary" } },
      ]);
      expect(result.toolResults).toEqual([
        {
          toolCallId: "abc",
          toolName: "searchProfileNotes",
          output: { matches: [{ filename: "cv.md", snippet: "..." }] },
        },
      ]);
    });

    it("throws the error message when the stream ends on an error event", async () => {
      const events: ProviderStreamEvent[] = [
        { type: "text-delta", text: "partial" },
        { type: "error", message: "provider unavailable" },
      ];

      await expect(collectProviderResponse(fromArray(events))).rejects.toThrow(
        "provider unavailable",
      );
    });

    it("carries usage on the result when the done event reports it, and omits it — not zero-fills it — when the done event does not", async () => {
      const withUsage: ProviderStreamEvent[] = [
        {
          type: "done",
          model: "test-model",
          text: "hi",
          finishReason: "stop",
          usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15, cachedTokens: 2 },
        },
      ];
      const withoutUsage: ProviderStreamEvent[] = [
        { type: "done", model: "test-model", text: "hi", finishReason: "stop" },
      ];

      const resultWithUsage = await collectProviderResponse(fromArray(withUsage));
      expect(resultWithUsage.usage).toEqual({
        inputTokens: 10,
        outputTokens: 5,
        totalTokens: 15,
        cachedTokens: 2,
      });

      const resultWithoutUsage = await collectProviderResponse(fromArray(withoutUsage));
      expect(resultWithoutUsage.usage).toBeUndefined();
      expect("usage" in resultWithoutUsage).toBe(false);
    });

    it("throws if the stream ends without a terminal event (a malformed adapter)", async () => {
      const events: ProviderStreamEvent[] = [{ type: "text-delta", text: "only this" }];

      await expect(collectProviderResponse(fromArray(events))).rejects.toThrow(
        /without a done or error/,
      );
    });
  });
});

describe("collectProviderResponse with a signal (spec D10)", () => {
  it("reports cancellation, not a missing terminal, when its signal aborted", async () => {
    const controller = new AbortController();
    async function* stream(): AsyncGenerator<ProviderStreamEvent> {
      yield { type: "text-delta", text: "partial" };
      controller.abort();
    }

    await expect(
      collectProviderResponse(stream(), { signal: controller.signal }),
    ).rejects.toBeInstanceOf(ProviderCancelledError);
  });

  it("still reports a missing terminal when nothing aborted", async () => {
    async function* stream(): AsyncGenerator<ProviderStreamEvent> {
      yield { type: "text-delta", text: "partial" };
    }

    await expect(
      collectProviderResponse(stream(), { signal: new AbortController().signal }),
    ).rejects.toThrow(/without a done or error event/);
  });
});
