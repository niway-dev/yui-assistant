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
  it.each([
    ["gemini", 20_000],
    ["local-llama", 90_000],
  ] as const)("bounds the first chunk for %s at %i ms", async (reasoningMode, limit) => {
    vi.useFakeTimers();
    try {
      const onTimeout = vi.fn();
      const events = drain(
        runProviderStream({
          port: fakePort([], { hang: true }),
          providerRequest: REQUEST,
          signal: new AbortController().signal,
          reasoningMode,
          onTimeout,
        }),
      );
      await vi.advanceTimersByTimeAsync(limit - 1);
      expect(onTimeout).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(await events).toEqual([{ type: "error", message: ASK_TIMEOUT_MESSAGE }]);
      expect(onTimeout).toHaveBeenCalledExactlyOnceWith("first-chunk");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the local overall deadline at 120 seconds after an early first chunk", async () => {
    vi.useFakeTimers();
    try {
      const onTimeout = vi.fn();
      const events = drain(
        runProviderStream({
          port: fakePort([{ type: "text-delta", text: "partial" }], { hang: true }),
          providerRequest: REQUEST,
          signal: new AbortController().signal,
          reasoningMode: "local-llama",
          onTimeout,
        }),
      );
      await vi.advanceTimersByTimeAsync(119_999);
      expect(onTimeout).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect((await events).at(-1)).toEqual({ type: "error", message: ASK_TIMEOUT_MESSAGE });
      expect(onTimeout).toHaveBeenCalledExactlyOnceWith("overall");
    } finally {
      vi.useRealTimers();
    }
  });

  it("forwards every event and yields nothing extra when the provider sends a terminal done", async () => {
    const port = fakePort([
      { type: "text-delta", text: "hi" },
      { type: "done", model: "gemini-2.5-flash", text: "hi", finishReason: "stop" },
    ]);
    const controller = new AbortController();

    const events = await drain(
      runProviderStream({ port, providerRequest: REQUEST, signal: controller.signal }),
    );

    expect(events).toEqual([
      { type: "text-delta", text: "hi" },
      { type: "done", model: "gemini-2.5-flash", text: "hi", finishReason: "stop" },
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
      { type: "done", model: "gemini-2.5-flash", text: "ab", finishReason: "stop" },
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
    const port = fakePort([
      { type: "done", model: "gemini-2.5-flash", text: "ok", finishReason: "stop" },
    ]);
    const controller = new AbortController();

    await drain(runProviderStream({ port, providerRequest: REQUEST, signal: controller.signal }));

    // The `{ once: true }` abort listener either already fired or never will
    // again — this is just confirming the abort itself does not throw or
    // hang after the generator that installed it has finished.
    expect(() => controller.abort()).not.toThrow();
  });

  /**
   * A manual async iterable (not a generator function) so its own `return`
   * can be a spy — a generator function's `.return()` is synthesized by the
   * runtime and cannot be observed directly. `next` resolves once with an
   * event and then hangs forever; only `return()` (triggered by a consumer
   * leaving the loop early) ever settles the stream after that.
   */
  function controlledSourcePort() {
    const returnSpy = vi.fn(async () => ({ done: true as const, value: undefined }));
    let pulls = 0;
    const port: Pick<ProviderPort, "sendToProvider"> = {
      sendToProvider: () => ({
        [Symbol.asyncIterator]() {
          return {
            next: async (): Promise<IteratorResult<ProviderStreamEvent>> => {
              pulls += 1;
              if (pulls === 1) {
                return { done: false, value: { type: "text-delta", text: "partial" } };
              }
              return new Promise<IteratorResult<ProviderStreamEvent>>(() => {});
            },
            return: returnSpy,
          };
        },
      }),
    };
    return { port, returnSpy };
  }

  it("a consumer that breaks out early closes the source stream, clears both deadline timers, and detaches the abort listener", async () => {
    const { port, returnSpy } = controlledSourcePort();
    const controller = new AbortController();
    const addSpy = vi.spyOn(controller.signal, "addEventListener");
    const removeSpy = vi.spyOn(controller.signal, "removeEventListener");
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");

    const received: AskStreamEvent[] = [];
    for await (const event of runProviderStream({
      port,
      providerRequest: REQUEST,
      signal: controller.signal,
    })) {
      received.push(event);
      break;
    }

    expect(received).toEqual([{ type: "text-delta", text: "partial" }]);
    // The source's own stream was closed, not just abandoned.
    expect(returnSpy).toHaveBeenCalledOnce();
    // Every timer `withDeadlines` armed (here: just the first-chunk timer,
    // disarmed the moment the first event arrived) was cleared — none is
    // left pending to fire after this test's fake timers, if any, advance.
    const armed = setTimeoutSpy.mock.calls.length;
    const cleared = clearTimeoutSpy.mock.calls.length;
    expect(cleared).toBe(armed);
    // The caller-signal abort listener installed at the start of the run was
    // removed in `runProviderStream`'s own `finally`, not left dangling on a
    // signal that may live far longer than this one run.
    expect(addSpy).toHaveBeenCalledExactlyOnceWith("abort", expect.any(Function), {
      once: true,
    });
    expect(removeSpy).toHaveBeenCalledExactlyOnceWith("abort", expect.any(Function));
  });

  it("a consumer that throws out of its loop also closes the source stream, clears both deadline timers, and detaches the abort listener", async () => {
    const { port, returnSpy } = controlledSourcePort();
    const controller = new AbortController();
    const addSpy = vi.spyOn(controller.signal, "addEventListener");
    const removeSpy = vi.spyOn(controller.signal, "removeEventListener");
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");

    const boom = new Error("consumer blew up");
    await expect(
      (async () => {
        for await (const _event of runProviderStream({
          port,
          providerRequest: REQUEST,
          signal: controller.signal,
        })) {
          throw boom;
        }
      })(),
    ).rejects.toBe(boom);

    expect(returnSpy).toHaveBeenCalledOnce();
    const armed = setTimeoutSpy.mock.calls.length;
    const cleared = clearTimeoutSpy.mock.calls.length;
    expect(cleared).toBe(armed);
    expect(addSpy).toHaveBeenCalledExactlyOnceWith("abort", expect.any(Function), {
      once: true,
    });
    expect(removeSpy).toHaveBeenCalledExactlyOnceWith("abort", expect.any(Function));
  });

  /**
   * A provider that ignores its signal entirely (Gemini before it was handed
   * `abortSignal`): Cancel must still end the run at once, not at the next
   * chunk or the 20 s first-chunk deadline (spec I4).
   */
  it("yields cancelled at once when the caller aborts while a provider that ignores abort never yields", async () => {
    vi.useFakeTimers();
    try {
      let providerSignal: AbortSignal | undefined;
      const port: Pick<ProviderPort, "sendToProvider"> = {
        sendToProvider: (_request, signal) => {
          providerSignal = signal;
          return {
            [Symbol.asyncIterator]() {
              return { next: () => new Promise<IteratorResult<ProviderStreamEvent>>(() => {}) };
            },
          };
        },
      };
      const controller = new AbortController();
      const iterator = runProviderStream({
        port,
        providerRequest: REQUEST,
        signal: controller.signal,
      })[Symbol.asyncIterator]();

      const first = iterator.next();
      await vi.advanceTimersByTimeAsync(0);
      controller.abort();
      await vi.advanceTimersByTimeAsync(0);

      expect(await first).toEqual({ done: false, value: { type: "cancelled" } });
      expect(providerSignal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("aborts the signal it handed the provider when the consumer returns early", async () => {
    let providerSignal: AbortSignal | undefined;
    const port: Pick<ProviderPort, "sendToProvider"> = {
      async *sendToProvider(_request, signal) {
        providerSignal = signal;
        yield { type: "text-delta", text: "partial" };
        await new Promise<never>(() => {});
      },
    };
    const controller = new AbortController();

    for await (const _event of runProviderStream({
      port,
      providerRequest: REQUEST,
      signal: controller.signal,
    })) {
      break;
    }

    expect(providerSignal?.aborted).toBe(true);
    expect(controller.signal.aborted).toBe(false);
  });
});
