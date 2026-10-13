/**
 * `runChat` and `coalesceModels` are what every `@tanstack/ai`-backed provider
 * shares; these tests drive `runChat` through the real `chat()` engine with
 * our own `GeminiTextAdapter` and only the SDK client faked.
 */

import type {
  ProviderRequest,
  ProviderStreamEvent,
} from "@invisible-assistant/overlay-core/provider-port";
import { EventType, toolDefinition } from "@tanstack/ai";
import type { AnyTextAdapter, TextOptions } from "@tanstack/ai";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { EMPTY_ANSWER_MESSAGE, runChat } from "./chat-provider";
import { GeminiTextAdapter } from "./gemini-text-adapter";
import type { GeminiSdkClient, GeminiStreamChunk } from "./gemini-sdk-types";

const REQUEST: ProviderRequest = {
  model: "gemini-3.5-flash",
  systemPrompt: "instructions",
  messages: [{ role: "user", content: "How do you fetch in React?" }],
};

function adapterFor(respond: () => AsyncIterable<GeminiStreamChunk>): GeminiTextAdapter {
  const client: GeminiSdkClient = { models: { generateContentStream: async () => respond() } };
  return new GeminiTextAdapter({ client }, REQUEST.model);
}

async function collect(stream: AsyncIterable<ProviderStreamEvent>): Promise<ProviderStreamEvent[]> {
  const events: ProviderStreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe("runChat", () => {
  it("ends without a terminal when its signal aborts mid-answer (ADR-0034 D2)", async () => {
    const controller = new AbortController();
    const adapter = adapterFor(() =>
      (async function* (): AsyncGenerator<GeminiStreamChunk> {
        yield { candidates: [{ content: { parts: [{ text: "Use useEffect " }] } }] };
        controller.abort();
        // A stream that then just ends, as an aborted fetch body can.
      })(),
    );

    const events = await collect(runChat(adapter, REQUEST, [], controller.signal));

    expect(events).toEqual([{ type: "text-delta", text: "Use useEffect " }]);
  });

  it("still yields done for a run that finished normally", async () => {
    const adapter = adapterFor(() =>
      (async function* (): AsyncGenerator<GeminiStreamChunk> {
        yield { candidates: [{ content: { parts: [{ text: "Done." }] }, finishReason: "STOP" }] };
      })(),
    );

    const events = await collect(runChat(adapter, REQUEST, [], new AbortController().signal));

    expect(events.at(-1)).toEqual({
      type: "done",
      text: "Done.",
      finishReason: "stop",
      model: "gemini-3.5-flash",
    });
  });

  /** ADR-0034 D3: a completion with no text and no tool call is not an answer. */
  it("turns a run that drained with no text into an empty error, through onRunError", async () => {
    const adapter = adapterFor(() =>
      (async function* (): AsyncGenerator<GeminiStreamChunk> {
        yield { candidates: [{ content: { parts: [] }, finishReason: "STOP" }] };
      })(),
    );
    const onRunError = vi.fn(() => undefined);

    const events = await collect(
      runChat(adapter, REQUEST, [], new AbortController().signal, undefined, onRunError),
    );

    expect(events).toEqual([
      { type: "error", message: EMPTY_ANSWER_MESSAGE, model: "gemini-3.5-flash" },
    ]);
    expect(onRunError).toHaveBeenCalledWith(EMPTY_ANSWER_MESSAGE, "empty");
  });

  /**
   * D4: "Let me check.The answer…" — a later turn's text is separated by a
   * paragraph break, emitted as a delta so `done.text` equals what was shown.
   */
  it("separates a tool turn's text from the next turn's with a paragraph break delta", async () => {
    let call = 0;
    const adapter = adapterFor(() => {
      call += 1;
      return (async function* (): AsyncGenerator<GeminiStreamChunk> {
        if (call === 1) {
          yield {
            candidates: [
              {
                content: {
                  parts: [
                    { text: "Let me check." },
                    { functionCall: { name: "lookup", args: { query: "x" }, id: "c1" } },
                  ],
                },
                finishReason: "STOP",
              },
            ],
          };
          return;
        }
        yield {
          candidates: [{ content: { parts: [{ text: "The answer." }] }, finishReason: "STOP" }],
        };
      })();
    });
    const lookup = toolDefinition({
      name: "lookup",
      description: "Look something up.",
      inputSchema: z.object({ query: z.string() }),
      outputSchema: z.object({ found: z.boolean() }),
    }).server(async () => ({ found: true }));

    const events = await collect(
      runChat(adapter, REQUEST, [lookup] as never, new AbortController().signal),
    );

    const deltas = events.flatMap((event) => (event.type === "text-delta" ? [event.text] : []));
    expect(deltas).toEqual(["Let me check.", "\n\n", "The answer."]);
    expect(events.at(-1)).toMatchObject({ type: "done", text: deltas.join("") });
  });
});

/** An adapter scripted with raw AG-UI chunks, for endings our Gemini adapter never produces. */
function scriptedAdapter(model: string, chunks: Array<Record<string, unknown>>): AnyTextAdapter {
  return {
    kind: "text",
    name: "scripted",
    model,
    async *chatStream(_options: TextOptions<Record<string, unknown>>) {
      const base = { runId: "r", threadId: "t", model, timestamp: Date.now() };
      yield { ...base, type: EventType.RUN_STARTED };
      for (const chunk of chunks) yield { ...base, ...chunk };
    },
    structuredOutput: () => Promise.reject(new Error("unused")),
  } as unknown as AnyTextAdapter;
}

const TEXT = (delta: string) => [
  { type: EventType.TEXT_MESSAGE_START, messageId: "m", role: "assistant" },
  { type: EventType.TEXT_MESSAGE_CONTENT, messageId: "m", delta, content: delta },
  { type: EventType.TEXT_MESSAGE_END, messageId: "m" },
];

describe("runChat — truncation (ADR-0034 D3)", () => {
  const MAX_TOKENS = {
    type: EventType.RUN_ERROR,
    message: "The response was cut off because the maximum token limit was reached.",
    code: "max_tokens",
    error: { message: "cut off", code: "max_tokens" },
  };

  it("keeps an answer cut by the length limit as done with finishReason length", async () => {
    const onRunError = vi.fn(() => "should not be used");
    const events = await collect(
      runChat(
        scriptedAdapter("claude-sonnet-5-5", [...TEXT("A long answer"), MAX_TOKENS]),
        REQUEST,
        [],
        new AbortController().signal,
        undefined,
        onRunError,
      ),
    );

    expect(events.at(-1)).toEqual({
      type: "done",
      text: "A long answer",
      finishReason: "length",
      model: "claude-sonnet-5-5",
    });
    expect(onRunError).not.toHaveBeenCalled();
  });

  it("treats a length limit hit before any text as an empty answer", async () => {
    const events = await collect(
      runChat(
        scriptedAdapter("claude-sonnet-5-5", [MAX_TOKENS]),
        REQUEST,
        [],
        new AbortController().signal,
      ),
    );

    expect(events).toEqual([
      { type: "error", message: EMPTY_ANSWER_MESSAGE, model: "claude-sonnet-5-5" },
    ]);
  });

  it("keeps OpenAI's max_output_tokens incomplete response with text as done/length", async () => {
    const events = await collect(
      runChat(
        scriptedAdapter("gpt-6-sol", [
          ...TEXT("Partial"),
          {
            type: EventType.RUN_ERROR,
            message: "max_output_tokens",
            code: "incomplete",
            error: { message: "max_output_tokens", code: "incomplete" },
          },
        ]),
        REQUEST,
        [],
        new AbortController().signal,
      ),
    );

    expect(events.at(-1)).toMatchObject({ type: "done", finishReason: "length", text: "Partial" });
  });
});

/**
 * The thinking-models stack (ADR-0041) sums usage over every tool turn; the
 * stream stack (ADR-0034) reshaped how a run ends. Both hold at once.
 */
describe("runChat — usage across turns, with the stream endings (ADR-0041 with ADR-0034)", () => {
  const FINISHED = (usage: Record<string, unknown>, finishReason = "tool_calls") => ({
    type: EventType.RUN_FINISHED,
    finishReason,
    usage,
  });

  it("sums every turn's usage into a done that also carries the turn separator and the model", async () => {
    let call = 0;
    const adapter = adapterFor(() => {
      call += 1;
      return (async function* (): AsyncGenerator<GeminiStreamChunk> {
        if (call === 1) {
          yield {
            candidates: [
              {
                content: {
                  parts: [
                    { text: "Let me check." },
                    { functionCall: { name: "lookup", args: { query: "x" }, id: "c1" } },
                  ],
                },
                finishReason: "STOP",
              },
            ],
            usageMetadata: {
              promptTokenCount: 100,
              candidatesTokenCount: 10,
              totalTokenCount: 110,
            },
          };
          return;
        }
        yield {
          candidates: [{ content: { parts: [{ text: "The answer." }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 130, candidatesTokenCount: 20, totalTokenCount: 150 },
        };
      })();
    });
    const lookup = toolDefinition({
      name: "lookup",
      description: "Look something up.",
      inputSchema: z.object({ query: z.string() }),
      outputSchema: z.object({ found: z.boolean() }),
    }).server(async () => ({ found: true }));

    const events = await collect(
      runChat(adapter, REQUEST, [lookup] as never, new AbortController().signal),
    );

    expect(events.at(-1)).toEqual({
      type: "done",
      text: "Let me check.\n\nThe answer.",
      finishReason: "stop",
      model: "gemini-3.5-flash",
      usage: { inputTokens: 230, outputTokens: 30, totalTokens: 260, turns: 2 },
    });
  });

  it("keeps the usage of the turns that finished when a later turn is cut off by the length limit", async () => {
    // Turn one is a real Gemini tool call that reports usage; turn two is cut
    // off by Anthropic-style `max_tokens` after some text.
    const toolTurn = adapterFor(() =>
      (async function* (): AsyncGenerator<GeminiStreamChunk> {
        yield {
          candidates: [
            {
              content: {
                parts: [{ functionCall: { name: "lookup", args: { query: "x" }, id: "c1" } }],
              },
              finishReason: "STOP",
            },
          ],
          usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 5, totalTokenCount: 55 },
        };
      })(),
    );
    const cutTurn = scriptedAdapter("gemini-3.5-flash", [
      ...TEXT("A long answer"),
      {
        type: EventType.RUN_ERROR,
        message: "cut off",
        code: "max_tokens",
        error: { message: "cut off", code: "max_tokens" },
      },
    ]);
    let call = 0;
    const adapter = {
      ...cutTurn,
      chatStream: (options: TextOptions<Record<string, unknown>>) =>
        ++call === 1 ? toolTurn.chatStream(options) : cutTurn.chatStream(options),
    } as unknown as AnyTextAdapter;
    const lookup = toolDefinition({
      name: "lookup",
      description: "Look something up.",
      inputSchema: z.object({ query: z.string() }),
      outputSchema: z.object({ found: z.boolean() }),
    }).server(async () => ({ found: true }));

    const events = await collect(
      runChat(adapter, REQUEST, [lookup] as never, new AbortController().signal),
    );

    expect(events.at(-1)).toEqual({
      type: "done",
      text: "A long answer",
      finishReason: "length",
      model: "gemini-3.5-flash",
      usage: { inputTokens: 50, outputTokens: 5, totalTokens: 55, turns: 1 },
    });
  });

  /**
   * `chat()` moves `finishReason` into `metadata.tanstack`; a real adapter's
   * length stop must still reach `done` as `length` (ADR-0034 D3).
   */
  it("reports a Gemini MAX_TOKENS stop after some text as done/length through the real chat() engine", async () => {
    const adapter = adapterFor(() =>
      (async function* (): AsyncGenerator<GeminiStreamChunk> {
        yield { candidates: [{ content: { parts: [{ text: "Partial " }] } }] };
        yield { candidates: [{ content: { parts: [] }, finishReason: "MAX_TOKENS" }] };
      })(),
    );

    const events = await collect(runChat(adapter, REQUEST, [], new AbortController().signal));

    expect(events.at(-1)).toEqual({
      type: "done",
      text: "Partial ",
      finishReason: "length",
      model: "gemini-3.5-flash",
    });
  });

  /**
   * The chain retries any `empty` the same way (ADR-0034 D3), but a key test
   * must say "the model ran out of room" for a length stop before any text
   * (thinking-models spec, D11). `endedBy` carries that reason.
   */
  it("tells onRunError that an empty answer was a length stop, for both ways a provider reports one", async () => {
    const viaRunError = vi.fn(() => undefined);
    await collect(
      runChat(
        scriptedAdapter("claude-sonnet-5-5", [
          {
            type: EventType.RUN_ERROR,
            message: "cut off",
            code: "max_tokens",
            error: { message: "cut off", code: "max_tokens" },
          },
        ]),
        REQUEST,
        [],
        new AbortController().signal,
        undefined,
        viaRunError,
      ),
    );
    const viaFinish = vi.fn(() => undefined);
    await collect(
      runChat(
        scriptedAdapter("gemini-3.8-flash", [
          FINISHED({ promptTokens: 5, completionTokens: 1024, totalTokens: 1029 }, "length"),
        ]),
        REQUEST,
        [],
        new AbortController().signal,
        undefined,
        viaFinish,
      ),
    );

    expect(viaRunError).toHaveBeenCalledWith(EMPTY_ANSWER_MESSAGE, "empty", "length");
    expect(viaFinish).toHaveBeenCalledWith(EMPTY_ANSWER_MESSAGE, "empty", "length");
  });
});
