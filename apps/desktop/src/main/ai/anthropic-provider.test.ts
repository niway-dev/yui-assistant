import {
  collectProviderResponse,
  type ProviderStreamEvent,
} from "@invisible-assistant/overlay-core/provider-port";
import type { AnyTextAdapter, TextOptions } from "@tanstack/ai";
import { EventType } from "@tanstack/ai";
import {
  createAnthropicChatWithClient,
  type AnthropicMessagesClient,
} from "@tanstack/ai-anthropic";
import { describe, expect, it } from "vitest";
import { BLOCKED_ANSWER_MESSAGE, EMPTY_ANSWER_MESSAGE } from "./answer-messages";
import {
  ANTHROPIC_FRIENDLY_MESSAGES,
  classifyAnthropicError,
  createAnthropicAdapter,
  createAnthropicProvider,
  friendlyAnthropicError,
} from "./anthropic-provider";

type Script =
  | { answer: string; cutOff?: boolean; incomplete?: boolean }
  | { error: string; code?: string };

/**
 * A stand-in for `@tanstack/ai-anthropic`'s adapter: answers or fails per
 * model, and records the model options and system prompts each call received.
 */
function fakeAdapters(script: Record<string, Script>) {
  const calls: Array<{ model: string; reasoning: unknown; systemPrompts: unknown }> = [];
  const createAdapter = (model: string): AnyTextAdapter =>
    ({
      kind: "text",
      name: "anthropic",
      model,
      async *chatStream(options: TextOptions<Record<string, unknown>>) {
        calls.push({
          model,
          reasoning: options.reasoning,
          systemPrompts: options.systemPrompts,
        });
        const step = script[model] ?? { error: "unscripted model", code: "404" };
        const base = { runId: "r", threadId: "t", model, timestamp: Date.now() };
        if ("error" in step) {
          yield {
            ...base,
            type: EventType.RUN_ERROR,
            message: step.error,
            code: step.code,
            error: { message: step.error, code: step.code },
          };
          return;
        }
        yield { ...base, type: EventType.RUN_STARTED };
        if (step.answer) {
          yield { ...base, type: EventType.TEXT_MESSAGE_START, messageId: "m", role: "assistant" };
          yield {
            ...base,
            type: EventType.TEXT_MESSAGE_CONTENT,
            messageId: "m",
            delta: step.answer,
            content: step.answer,
          };
          yield { ...base, type: EventType.TEXT_MESSAGE_END, messageId: "m" };
        }
        if (step.cutOff) {
          // What the real adapter yields for `stop_reason: "max_tokens"`.
          const message = "The response was cut off because the maximum token limit was reached.";
          yield {
            ...base,
            type: EventType.RUN_ERROR,
            message,
            code: "max_tokens",
            error: { message, code: "max_tokens" },
          };
          return;
        }
        if (step.incomplete) {
          // What @tanstack/ai-anthropic@1.4.2 yields when the body ends before a stop reason.
          const message = "Anthropic stream ended before a stop reason";
          yield {
            ...base,
            type: EventType.RUN_ERROR,
            message,
            code: "incomplete-stream",
            error: { message, code: "incomplete-stream" },
          };
          return;
        }
        yield { ...base, type: EventType.RUN_FINISHED, finishReason: "stop" };
      },
      structuredOutput: () => {
        throw new Error("unused");
      },
    }) as unknown as AnyTextAdapter;
  return { createAdapter, calls };
}

/**
 * The shape the Anthropic SDK gives a failed request: `<status> <body JSON>`
 * as the message, and the HTTP status the adapter turns into `code`.
 */
function anthropicApiError(status: number, type: string, message: string): Error {
  return Object.assign(
    new Error(`${status} ${JSON.stringify({ type: "error", error: { type, message } })}`),
    { status },
  );
}

/**
 * A stand-in for the Anthropic SDK's Messages client, under the real
 * `@tanstack/ai-anthropic` adapter: it records each request body and streams
 * one short text answer, so the test sees exactly what would reach Anthropic.
 */
function fakeMessagesClient(answer: string) {
  const requests: Array<Record<string, unknown>> = [];
  const client: AnthropicMessagesClient = {
    beta: {
      messages: {
        create: (async (params: Record<string, unknown>) => {
          requests.push(params);
          return (async function* () {
            yield {
              type: "message_start",
              message: { id: "msg", usage: { input_tokens: 10, output_tokens: 0 } },
            };
            yield {
              type: "content_block_start",
              index: 0,
              content_block: { type: "text", text: "" },
            };
            yield {
              type: "content_block_delta",
              index: 0,
              delta: { type: "text_delta", text: answer },
            };
            yield { type: "content_block_stop", index: 0 };
            yield {
              type: "message_delta",
              delta: { stop_reason: "end_turn" },
              usage: { input_tokens: 10, output_tokens: 3, cache_read_input_tokens: 900 },
            };
            yield { type: "message_stop" };
          })();
        }) as unknown as AnthropicMessagesClient["beta"]["messages"]["create"],
      },
    },
  };
  return { client, requests };
}

const request = {
  model: "claude-sonnet-5-5",
  systemPrompt: "instructions",
  messages: [{ role: "user" as const, content: "How do you fetch in React?" }],
  reasoningEffort: "low" as const,
};

function provider(createAdapter: (model: string) => AnyTextAdapter) {
  return createAnthropicProvider({
    apiKey: "sk-ant-unused",
    profilesRoot: "/profiles",
    profileSlug: "interview",
    withProfileNotesTool: false,
    createAdapter,
  });
}

describe("createAnthropicProvider (ADR-0031)", () => {
  it("answers on Sonnet, passes the effort through and marks the system prompt cacheable", async () => {
    const { createAdapter, calls } = fakeAdapters({
      "claude-sonnet-5-5": { answer: "Use fetch in useEffect." },
    });

    const response = await collectProviderResponse(provider(createAdapter).sendToProvider(request));

    expect(response.text).toBe("Use fetch in useEffect.");
    expect(calls).toEqual([
      {
        model: "claude-sonnet-5-5",
        reasoning: { level: "low", summary: false },
        systemPrompts: [
          { content: "instructions", metadata: { cache_control: { type: "ephemeral" } } },
        ],
      },
    ]);
  });

  it("passes high through as output_config.effort (ADR-0040)", async () => {
    const { createAdapter, calls } = fakeAdapters({ "claude-sonnet-5-5": { answer: "deep" } });

    await collectProviderResponse(
      provider(createAdapter).sendToProvider({ ...request, reasoningEffort: "high" }),
    );

    expect(calls[0]?.reasoning).toEqual({ level: "high", summary: false });
  });

  it("leaves the effort to Anthropic's own default when the request names none", async () => {
    const { createAdapter, calls } = fakeAdapters({ "claude-sonnet-5-5": { answer: "recap" } });

    await collectProviderResponse(
      provider(createAdapter).sendToProvider({ ...request, reasoningEffort: undefined }),
    );

    expect(calls[0]?.reasoning).toBeUndefined();
  });

  it("answers from Haiku when Sonnet is overloaded", async () => {
    const { createAdapter, calls } = fakeAdapters({
      "claude-sonnet-5-5": {
        error: '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
        code: "529",
      },
      "claude-haiku-5-5": { answer: "answered by Haiku" },
    });

    const response = await collectProviderResponse(provider(createAdapter).sendToProvider(request));

    expect(response.text).toBe("answered by Haiku");
    expect(calls.map((c) => c.model)).toEqual(["claude-sonnet-5-5", "claude-haiku-5-5"]);
  });

  it("falls back to Haiku when the stream is cut before any text", async () => {
    const { createAdapter, calls } = fakeAdapters({
      "claude-sonnet-5-5": {
        error: "Anthropic stream ended before a stop reason",
        code: "incomplete-stream",
      },
      "claude-haiku-5-5": { answer: "answered by Haiku" },
    });

    const response = await collectProviderResponse(provider(createAdapter).sendToProvider(request));

    expect(response.text).toBe("answered by Haiku");
    expect(calls.map((c) => c.model)).toEqual(["claude-sonnet-5-5", "claude-haiku-5-5"]);
  });

  it("surfaces an error without falling back or reporting done when the stream is cut after text", async () => {
    const { createAdapter, calls } = fakeAdapters({
      "claude-sonnet-5-5": { answer: "half an", incomplete: true },
      "claude-haiku-5-5": { answer: "answered by Haiku" },
    });

    const events: ProviderStreamEvent[] = [];
    for await (const event of provider(createAdapter).sendToProvider(request)) {
      events.push(event);
    }

    expect(events.some((e) => e.type === "text-delta" && e.text === "half an")).toBe(true);
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(events.at(-1)).toMatchObject({
      type: "error",
      message: friendlyAnthropicError(
        "overloaded",
        "Anthropic stream ended before a stop reason",
        "incomplete-stream",
      ),
      model: "claude-sonnet-5-5",
    });
    expect(calls.map((c) => c.model)).toEqual(["claude-sonnet-5-5"]);
  });

  it("keeps an answer cut at the length limit as a finished answer, not an outage", async () => {
    const { createAdapter } = fakeAdapters({
      "claude-sonnet-5-5": { answer: "A long listing", cutOff: true },
    });

    const response = await collectProviderResponse(provider(createAdapter).sendToProvider(request));

    expect(response).toMatchObject({ text: "A long listing", finishReason: "length" });
  });

  it("treats a length limit hit before any text as an empty answer and tries Haiku", async () => {
    const { createAdapter, calls } = fakeAdapters({
      "claude-sonnet-5-5": { answer: "", cutOff: true },
      "claude-haiku-5-5": { answer: "answered by Haiku" },
    });

    const response = await collectProviderResponse(provider(createAdapter).sendToProvider(request));

    expect(response.text).toBe("answered by Haiku");
    expect(calls.map((c) => c.model)).toEqual(["claude-sonnet-5-5", "claude-haiku-5-5"]);
  });

  it("shows a friendly sentence, never Anthropic's raw message, and does not retry a bad key", async () => {
    const { createAdapter, calls } = fakeAdapters({
      "claude-sonnet-5-5": {
        error:
          '401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
        code: "401",
      },
    });

    await expect(
      collectProviderResponse(provider(createAdapter).sendToProvider(request)),
    ).rejects.toThrow("Anthropic rejected the API key. Check it in Settings.");
    expect(calls.map((c) => c.model)).toEqual(["claude-sonnet-5-5"]);
  });

  it("through the real adapter, sends the system prompt with cache_control and the effort under output_config", async () => {
    const { client, requests } = fakeMessagesClient("ok");
    const createAdapter = (model: string): AnyTextAdapter =>
      createAnthropicChatWithClient(
        model as Parameters<typeof createAnthropicChatWithClient>[0],
        client,
      );

    const response = await collectProviderResponse(provider(createAdapter).sendToProvider(request));

    expect(response.text).toBe("ok");
    expect(response.usage).toMatchObject({ cachedTokens: 900 });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      model: "claude-sonnet-5-5",
      system: [{ type: "text", text: "instructions", cache_control: { type: "ephemeral" } }],
      output_config: { effort: "low" },
      stream: true,
    });
    // Thinking stays adaptive with its text omitted, as the model's default:
    // Sonnet 5.5 rejects `{ type: "disabled" }` and every manual budget with
    // a 400. @tanstack/ai-anthropic@1.4.2 also sends block_binding with the
    // thinking-binding beta so a rewritten prefix drops stale signed blocks.
    expect(requests[0]).toMatchObject({
      thinking: {
        type: "adaptive",
        display: "omitted",
        block_binding: { prefix_mismatch_behavior: "drop_block" },
      },
      betas: expect.arrayContaining(["thinking-binding-controls-2026-08-01"]),
    });
    expect(requests[0]).not.toHaveProperty("thinking.budget_tokens");
  });

  it("through the real adapter, never lets a thinking block reach the answer (spec §6)", async () => {
    const events = [
      {
        type: "message_start",
        message: { id: "msg", usage: { input_tokens: 10, output_tokens: 0 } },
      },
      { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
      {
        type: "content_block_delta",
        index: 0,
        delta: { type: "thinking_delta", thinking: "The user wants hooks; weigh effects." },
      },
      {
        type: "content_block_delta",
        index: 0,
        delta: { type: "signature_delta", signature: "sig" },
      },
      { type: "content_block_stop", index: 0 },
      { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
      {
        type: "content_block_delta",
        index: 1,
        delta: { type: "text_delta", text: "Use useEffect." },
      },
      { type: "content_block_stop", index: 1 },
      {
        type: "message_delta",
        delta: { stop_reason: "end_turn" },
        usage: { input_tokens: 10, output_tokens: 30 },
      },
      { type: "message_stop" },
    ];
    const client: AnthropicMessagesClient = {
      beta: {
        messages: {
          create: (async () =>
            (async function* () {
              yield* events;
            })()) as unknown as AnthropicMessagesClient["beta"]["messages"]["create"],
        },
      },
    };
    const createAdapter = (model: string): AnyTextAdapter =>
      createAnthropicChatWithClient(
        model as Parameters<typeof createAnthropicChatWithClient>[0],
        client,
      );

    const streamed: string[] = [];
    let done = "";
    for await (const event of provider(createAdapter).sendToProvider(request)) {
      if (event.type === "text-delta") streamed.push(event.text);
      if (event.type === "done") done = event.text;
    }

    expect(streamed.join("")).toBe("Use useEffect.");
    expect(done).toBe("Use useEffect.");
  });

  it("through the real adapter, reads an SDK error's status and body as a model failure", async () => {
    let attempts = 0;
    const failing: AnthropicMessagesClient = {
      beta: {
        messages: {
          create: (async () => {
            attempts += 1;
            throw anthropicApiError(529, "overloaded_error", "Overloaded");
          }) as unknown as AnthropicMessagesClient["beta"]["messages"]["create"],
        },
      },
    };
    const createAdapter = (model: string): AnyTextAdapter =>
      createAnthropicChatWithClient(
        model as Parameters<typeof createAnthropicChatWithClient>[0],
        failing,
      );

    await expect(
      collectProviderResponse(provider(createAdapter).sendToProvider(request)),
    ).rejects.toThrow("Anthropic is unavailable right now. Try again in a moment.");
    // Sonnet, then Haiku: an overload is worth trying the next model for.
    expect(attempts).toBe(2);
  });
});

describe("classifyAnthropicError / friendlyAnthropicError", () => {
  it("tells model-level failures apart from ones every model would share", () => {
    expect(
      classifyAnthropicError(
        '429 {"type":"error","error":{"type":"rate_limit_error","message":"Number of request tokens has exceeded your per-minute rate limit"}}',
        "429",
      ),
    ).toBe("rate-limited");
    expect(
      classifyAnthropicError(
        '404 {"type":"error","error":{"type":"not_found_error","message":"model: claude-9"}}',
        "404",
      ),
    ).toBe("retired");
    expect(
      classifyAnthropicError(
        '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
        "529",
      ),
    ).toBe("overloaded");
    expect(
      classifyAnthropicError(
        '500 {"type":"error","error":{"type":"api_error","message":"Internal server error"}}',
        "500",
      ),
    ).toBe("overloaded");
    expect(
      classifyAnthropicError("Anthropic stream ended before a stop reason", "incomplete-stream"),
    ).toBe("overloaded");
    expect(
      classifyAnthropicError(
        '401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
        "401",
      ),
    ).toBe("other");
    expect(
      classifyAnthropicError(
        '400 {"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long"}}',
        "400",
      ),
    ).toBe("other");
  });

  it("names a rejected key, whatever the classification", () => {
    expect(friendlyAnthropicError("other", "authentication_error: invalid x-api-key", "401")).toBe(
      "Anthropic rejected the API key. Check it in Settings.",
    );
  });

  it("never offers 'try again' for a model that does not exist", () => {
    expect(friendlyAnthropicError("retired", "not_found_error", "404")).toBe(
      "This Anthropic model is not available. Update the app to use a current model.",
    );
  });

  it("names spent credits, which Anthropic reports as a 400 rather than a rate limit", () => {
    const raw =
      '400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}';
    expect(classifyAnthropicError(raw, "400")).toBe("other");
    expect(friendlyAnthropicError("other", raw, "400")).toBe(
      "Your Anthropic credit balance is too low. Check your plan and billing.",
    );
  });

  it("points a rate limit at the plan and billing", () => {
    expect(friendlyAnthropicError("rate-limited", "rate_limit_error", "429")).toBe(
      "Anthropic has reached its request limit. Try again shortly, or check your plan and billing.",
    );
  });
});

describe("classifyAnthropicError reads codes, not prose (spec D9)", () => {
  it.each([
    '400 {"type":"error","error":{"type":"invalid_request_error","message":"max_tokens: 500 is too low"}}',
    '400 {"type":"error","error":{"type":"invalid_request_error","message":"the api_error field is not allowed"}}',
    '400 {"type":"error","error":{"type":"invalid_request_error","message":"model overloaded_error is not a model"}}',
  ])("reads a 400 as other, whatever its message mentions: %s", (message) => {
    expect(classifyAnthropicError(message, "400")).toBe("other");
  });

  it("does not read a bare number or word in prose as a failure kind", () => {
    expect(classifyAnthropicError("Your prompt mentions 503 overloaded servers", undefined)).toBe(
      "other",
    );
  });

  it("reads the error type of a mid-stream error that carries no status", () => {
    expect(
      classifyAnthropicError(
        '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
        undefined,
      ),
    ).toBe("overloaded");
  });
});

describe("Anthropic errors reach the person only as product sentences (spec I6)", () => {
  const FRIENDLY = new Set([
    ...ANTHROPIC_FRIENDLY_MESSAGES,
    EMPTY_ANSWER_MESSAGE,
    BLOCKED_ANSWER_MESSAGE,
  ]);

  it.each([
    [
      '400 {"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long"}}',
      "400",
    ],
    [
      '400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low"}}',
      "400",
    ],
    [
      '401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
      "401",
    ],
    ['429 {"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}', "429"],
    ['404 {"type":"error","error":{"type":"not_found_error","message":"model: claude-9"}}', "404"],
    ['529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}', "529"],
    ["Connection error.", undefined],
  ])("turns %j into a friendly sentence", async (message, code) => {
    const { createAdapter } = fakeAdapters({
      "claude-sonnet-5-5": { error: message, ...(code ? { code } : {}) },
      "claude-haiku-5-5": { error: message, ...(code ? { code } : {}) },
    });

    const shown: string[] = [];
    for await (const event of provider(createAdapter).sendToProvider(request)) {
      if (event.type === "error") shown.push(event.message);
    }

    expect(shown).toHaveLength(1);
    expect(FRIENDLY.has(shown[0]!)).toBe(true);
  });
});

describe("Anthropic usage (ADR-0041, D7)", () => {
  type RawEvent = Record<string, unknown>;

  /** A Messages client streaming one text answer with the given `message_start` and `message_delta` usage. */
  function clientWith(startUsage: RawEvent, deltaUsage: RawEvent): AnthropicMessagesClient {
    const events: RawEvent[] = [
      { type: "message_start", message: { id: "msg", usage: startUsage } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: deltaUsage },
      { type: "message_stop" },
    ];
    return {
      beta: {
        messages: {
          create: (async () =>
            (async function* () {
              yield* events;
            })()) as unknown as AnthropicMessagesClient["beta"]["messages"]["create"],
        },
      },
    };
  }

  async function usageThrough(client: AnthropicMessagesClient) {
    const createAdapter = (model: string): AnyTextAdapter =>
      createAnthropicChatWithClient(
        model as Parameters<typeof createAnthropicChatWithClient>[0],
        client,
      );
    const response = await collectProviderResponse(provider(createAdapter).sendToProvider(request));
    return response.usage;
  }

  it("fills the input and cache counts a short message_delta leaves out, from message_start", async () => {
    const usage = await usageThrough(
      clientWith(
        {
          input_tokens: 40,
          cache_read_input_tokens: 900,
          cache_creation_input_tokens: 60,
          output_tokens: 1,
        },
        { output_tokens: 15 },
      ),
    );

    // Billed input is every part: 40 uncached + 900 read + 60 written.
    expect(usage).toEqual({
      inputTokens: 1000,
      outputTokens: 15,
      totalTokens: 1015,
      cachedTokens: 900,
      cacheWriteTokens: 60,
      turns: 1,
    });
  });

  it("does not count twice what a full, cumulative message_delta already carries", async () => {
    const full = {
      input_tokens: 40,
      cache_read_input_tokens: 900,
      cache_creation_input_tokens: 60,
      output_tokens: 15,
    };
    const usage = await usageThrough(clientWith({ ...full, output_tokens: 1 }, full));

    expect(usage).toMatchObject({ inputTokens: 1000, outputTokens: 15, totalTokens: 1015 });
  });

  it("leaves a call with no cache at all as plain input and output", async () => {
    const usage = await usageThrough(
      clientWith({ input_tokens: 25, output_tokens: 1 }, { output_tokens: 7 }),
    );

    expect(usage).toEqual({ inputTokens: 25, outputTokens: 7, totalTokens: 32, turns: 1 });
  });

  it("is what the production adapter factory uses, over the real SDK client", async () => {
    const sse = (event: RawEvent) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    const body = [
      {
        type: "message_start",
        message: {
          id: "msg",
          type: "message",
          role: "assistant",
          content: [],
          model: "claude-sonnet-5-5",
          usage: { input_tokens: 5, cache_read_input_tokens: 95, output_tokens: 1 },
        },
      },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 3 } },
      { type: "message_stop" },
    ]
      .map(sse)
      .join("");
    let sentHeaders: Headers | undefined;
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sentHeaders = new Headers(init?.headers);
      return new Response(body, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }) as unknown as typeof fetch;

    const createAdapter = (model: string) =>
      createAnthropicAdapter(model, "sk-ant-unused", { fetch: fakeFetch });
    const response = await collectProviderResponse(provider(createAdapter).sendToProvider(request));

    expect(response.text).toBe("ok");
    expect(response.usage).toMatchObject({ inputTokens: 100, cachedTokens: 95, outputTokens: 3 });
    expect(sentHeaders?.get("anthropic-beta")).toContain("thinking-binding-controls-2026-08-01");
  });
});

describe("Anthropic refusals (ADR-0034)", () => {
  it("shows a refusal with no text as blocked, without trying the next Claude model", async () => {
    const models: string[] = [];
    const refusingClient = {
      beta: {
        messages: {
          create: (async () =>
            (async function* () {
              yield { type: "message_start", message: { id: "msg", usage: { input_tokens: 5 } } };
              yield {
                type: "message_delta",
                delta: { stop_reason: "refusal" },
                usage: { output_tokens: 0 },
              };
              yield { type: "message_stop" };
            })()) as unknown as AnthropicMessagesClient["beta"]["messages"]["create"],
        },
      },
    } as AnthropicMessagesClient;
    const createAdapter = (model: string): AnyTextAdapter => {
      models.push(model);
      return createAnthropicChatWithClient(
        model as Parameters<typeof createAnthropicChatWithClient>[0],
        refusingClient,
      );
    };

    const shown: string[] = [];
    for await (const event of provider(createAdapter).sendToProvider(request)) {
      if (event.type === "error") shown.push(event.message);
    }

    expect(shown).toEqual([BLOCKED_ANSWER_MESSAGE]);
    expect(models).toEqual(["claude-sonnet-5-5"]);
  });
});
