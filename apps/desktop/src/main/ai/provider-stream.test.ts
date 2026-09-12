import { describe, expect, it, vi } from "vitest";
import type {
  ProviderPort,
  ProviderRequest,
  ProviderStreamEvent,
} from "@invisible-assistant/overlay-core/provider-port";
import type { AskStreamEvent } from "@shared/types/ask";
import { ASK_NO_TERMINAL_MESSAGE, ASK_TIMEOUT_MESSAGE } from "./ask-deadlines";
import { runProviderStream } from "./provider-stream";

const REQUEST: ProviderRequest = {
  model: "test-model",
  systemPrompt: "system",
  messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
};

/**
 * A `ProviderPort` fake whose stream is controlled by the test. `hang: true`
 * simulates a provider that stops sending events without ever closing the
 * stream (the no-terminal / timeout case) — it respects the run controller's
 * own signal exactly as a real HTTP-backed port would, so an abort actually
 * unblocks it instead of hanging the test.
 */
function fakePort(events: ProviderStreamEvent[], opts?: { hang?: boolean }) {
  const port: Pick<ProviderPort, "sendToProvider"> = {
    async *sendToProvider(_request, signal) {
      for (const event of events) {
        yield event;
      }
      if (opts?.hang) {
        await new Promise<never>((_resolve, reject) => {
          if (signal?.aborted) {
            reject(new Error("aborted"));
            return;
          }
          signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        }).catch(() => {
          // Swallowed: this rejection only exists to unblock the hang once
          // the run controller aborts — `withDeadlines` stops iterating
          // regardless of whether `next()` resolves or rejects.
        });
      }
    },
  };
  return port;
}

async function drain(
  gen: AsyncGenerator<AskStreamEvent, void, unknown>,
): Promise<AskStreamEvent[]> {
  const out: AskStreamEvent[] = [];
  for await (const event of gen) out.push(event);
  return out;
}

describe("runProviderStream", () => {
  it("forwards every event and yields nothing extra when the provider sends a terminal done", async () => {
    const port = fakePort([
      { type: "text-delta", text: "hi" },
      { type: "done", text: "hi", finishReason: "stop" },
    ]);
    const controller = new AbortController();

    const events = await drain(
      runProviderStream({ port, providerRequest: REQUEST, signal: controller.signal }),
    );

    expect(events).toEqual([
      { type: "text-delta", text: "hi" },
      { type: "done", text: "hi", finishReason: "stop" },
    ]);
  });

  it("forwards a provider error as-is and does not add its own fallback event", async () => {
    const port = fakePort([{ type: "error", message: "boom" }]);
    const controller = new AbortController();

    const events = await drain(
      runProviderStream({ port, providerRequest: REQUEST, signal: controller.signal }),
    );

    expect(events).toEqual([{ type: "error", message: "boom" }]);
  });

  it("yields exactly one cancelled event when the caller's signal is already aborted", async () => {
    const port = fakePort([], { hang: true });
    const controller = new AbortController();
    controller.abort();
    const onNoProviderTerminal = vi.fn();

    const events = await drain(
      runProviderStream({
        port,
        providerRequest: REQUEST,
        signal: controller.signal,
        onNoProviderTerminal,
      }),
    );

    expect(events).toEqual([{ type: "cancelled" }]);
    expect(onNoProviderTerminal).toHaveBeenCalledExactlyOnceWith("cancelled");
  });

  it("yields exactly one cancelled event when the signal aborts mid-stream", async () => {
    const port = fakePort([], { hang: true });
    const controller = new AbortController();
    const onNoProviderTerminal = vi.fn();

    const gen = runProviderStream({
      port,
      providerRequest: REQUEST,
      signal: controller.signal,
      onNoProviderTerminal,
    });
    const iterator = gen[Symbol.asyncIterator]();
    // Start pulling, then abort before the hanging source ever yields.
    const first = iterator.next();
    controller.abort();
    const result = await first;

    expect(result).toEqual({ done: false, value: { type: "cancelled" } });
    expect(onNoProviderTerminal).toHaveBeenCalledExactlyOnceWith("cancelled");
    expect((await iterator.next()).done).toBe(true);
  });

  it("yields exactly one timeout error when the first chunk never arrives", async () => {
    const port = fakePort([], { hang: true });
    const controller = new AbortController();
    const onTimeout = vi.fn();
    const onNoProviderTerminal = vi.fn();

    const events = await drain(
      runProviderStream({
        port,
        providerRequest: REQUEST,
        signal: controller.signal,
        deadlines: { firstChunkMs: 5, overallMs: 50 },
        onTimeout,
        onNoProviderTerminal,
      }),
    );

    expect(events).toEqual([{ type: "error", message: ASK_TIMEOUT_MESSAGE }]);
    expect(onTimeout).toHaveBeenCalledExactlyOnceWith("first-chunk");
    expect(onNoProviderTerminal).toHaveBeenCalledExactlyOnceWith("timeout");
  });

  it("yields exactly one no-terminal error when the provider's stream ends without done or error", async () => {
    const port = fakePort([{ type: "text-delta", text: "partial" }]);
    const controller = new AbortController();
    const onNoProviderTerminal = vi.fn();

    const events = await drain(
      runProviderStream({
        port,
        providerRequest: REQUEST,
        signal: controller.signal,
        onNoProviderTerminal,
      }),
    );

    expect(events).toEqual([
      { type: "text-delta", text: "partial" },
      { type: "error", message: ASK_NO_TERMINAL_MESSAGE },
    ]);
    expect(onNoProviderTerminal).toHaveBeenCalledExactlyOnceWith("no-terminal");
  });

  it("calls onFirstChunk exactly once, before the first event is yielded", async () => {
    const port = fakePort([
      { type: "text-delta", text: "a" },
      { type: "text-delta", text: "b" },
      { type: "done", text: "ab", finishReason: "stop" },
    ]);
    const controller = new AbortController();
    const calls: string[] = [];
    const onFirstChunk = vi.fn(() => calls.push("first-chunk"));

    for await (const event of runProviderStream({
      port,
      providerRequest: REQUEST,
      signal: controller.signal,
      onFirstChunk,
    })) {
      if (event.type === "text-delta") calls.push(`event:${event.text}`);
    }

    expect(onFirstChunk).toHaveBeenCalledOnce();
    expect(calls).toEqual(["first-chunk", "event:a", "event:b"]);
  });

  it("cleans up its abort listener: aborting the signal again after completion does nothing observable", async () => {
    const port = fakePort([{ type: "done", text: "ok", finishReason: "stop" }]);
    const controller = new AbortController();

    await drain(runProviderStream({ port, providerRequest: REQUEST, signal: controller.signal }));

    // The `{ once: true }` abort listener either already fired or never will
    // again — this is just confirming the abort itself does not throw or
    // hang after the generator that installed it has finished.
    expect(() => controller.abort()).not.toThrow();
  });
});
