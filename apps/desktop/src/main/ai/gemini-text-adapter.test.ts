/**
 * The "adapter integration tests as the upgrade gate" `docs/execution-plan.md`
 * Phase 8 asks for: this drives the REAL, installed `@tanstack/ai@0.53.0`
 * `chat()` engine against our real `GeminiTextAdapter`, with only the
 * `@google/genai` SDK client faked at the boundary — never a real network
 * call, never a real API key. If a future `@tanstack/ai` upgrade changes how
 * `chat()` interprets a `TextAdapter`'s events, these tests are what would
 * catch it, per ADR-0003/09 §6's own "upgrade it only with its adapter
 * integration tests passing."
 */

import { chat, toolDefinition } from "@tanstack/ai";
import type { TextOptions } from "@tanstack/ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { clearSinks, registerSink } from "../observability/log";
import type { LogRecord } from "@shared/types/log";
import {
  classifyGeminiError,
  friendlyGeminiError,
  GeminiTextAdapter,
  geminiThinkingLevel,
} from "./gemini-text-adapter";
import type {
  GeminiGenerateContentParams,
  GeminiSdkClient,
  GeminiStreamChunk,
} from "./gemini-sdk-types";

async function* streamOf(chunks: GeminiStreamChunk[]): AsyncGenerator<GeminiStreamChunk> {
  for (const chunk of chunks) yield chunk;
}

describe("GeminiTextAdapter, driven by the real @tanstack/ai chat() engine", () => {
  it("streams a plain text answer end to end with no tool involved", async () => {
    const generateContentStream = vi.fn(async (_params: GeminiGenerateContentParams) =>
      streamOf([
        { candidates: [{ content: { parts: [{ text: "The " }] } }] },
        { candidates: [{ content: { parts: [{ text: "answer is 42." }] } }] },
        { candidates: [{ content: { parts: [] }, finishReason: "STOP" }] },
      ]),
    );
    const client: GeminiSdkClient = { models: { generateContentStream } };
    const adapter = new GeminiTextAdapter({ client }, "gemini-2.5-flash");

    const stream = chat({
      adapter,
      threadId: "t",
      systemPrompts: ["You are a helpful test assistant."],
      messages: [{ role: "user", content: "What is the answer?" }],
    });

    let finalText = "";
    let sawRunFinished = false;
    for await (const event of stream) {
      if (event.type === "TEXT_MESSAGE_CONTENT" && "delta" in event) {
        finalText += String(event.delta);
      }
      if (event.type === "RUN_FINISHED") sawRunFinished = true;
    }

    expect(finalText).toBe("The answer is 42.");
    expect(sawRunFinished).toBe(true);
    expect(generateContentStream).toHaveBeenCalledTimes(1);
    const call = generateContentStream.mock.calls[0]?.[0];
    expect(call?.model).toBe("gemini-2.5-flash");
    expect(call?.config?.systemInstruction).toBe("You are a helpful test assistant.");
  });

  it("surfaces a RUN_ERROR event when the underlying SDK call throws, never a thrown exception out of chatStream", async () => {
    const generateContentStream = vi.fn(async () => {
      throw new Error("simulated network failure");
    });
    const client: GeminiSdkClient = { models: { generateContentStream } };
    const adapter = new GeminiTextAdapter({ client }, "gemini-2.5-flash");

    const stream = chat({ adapter, threadId: "t", messages: [{ role: "user", content: "hi" }] });

    const events: string[] = [];
    let errorMessage: string | undefined;
    for await (const event of stream) {
      events.push(event.type);
      if (event.type === "RUN_ERROR" && "message" in event) errorMessage = event.message;
    }

    expect(events).toContain("RUN_ERROR");
    expect(errorMessage).toBe("Gemini is unavailable right now. Try again in a moment.");
  });

  it("turns Gemini's raw quota payload into a short retry message", () => {
    const raw = new Error(
      '{"error":{"code":429,"message":"Quota exceeded. Please retry in 35.184 seconds.","status":"RESOURCE_EXHAUSTED"}}',
    );

    expect(friendlyGeminiError(raw)).toBe(
      "Gemini has reached its request limit. Try again in about 36 seconds.",
    );
  });

  describe("a spending cap is not a per-model limit (spec 2026-10-13, D10)", () => {
    const cap = new Error(
      '{"error":{"code":429,"message":"Your project has exceeded its monthly spending cap. Raise it in Google AI Studio.","status":"RESOURCE_EXHAUSTED"}}',
    );

    it("classifies as other, so the fallback model is not tried", () => {
      expect(classifyGeminiError(cap)).toBe("other");
    });

    it("says what to do instead of promising a retry", () => {
      expect(friendlyGeminiError(cap)).toBe(
        "Gemini has reached the spending limit set for this project. Raise it in Google AI Studio, then try again.",
      );
    });

    it("still treats an ordinary per-model 429, even one that mentions billing, as rate-limited", () => {
      const ordinary = new Error(
        '{"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.","status":"RESOURCE_EXHAUSTED"}}',
      );
      expect(classifyGeminiError(ordinary)).toBe("rate-limited");
    });

    /**
     * Classifiers read codes and statuses, not prose (answer-stream spec D9).
     * The cap is the exception: Google sends it with the same 429 and
     * RESOURCE_EXHAUSTED as an ordinary quota, so only its wording tells them
     * apart. The wording is therefore read only on a quota status, and never
     * turns another failure into "do not retry".
     */
    it("reads the spending-cap wording only on a quota status, never on a 400 or a 503", () => {
      const rejected = new Error(
        '{"error":{"code":400,"message":"Field spending_cap is unknown: no spending cap here.","status":"INVALID_ARGUMENT"}}',
      );
      const busy = new Error(
        '{"error":{"code":503,"message":"Busy; your spending limit is fine.","status":"UNAVAILABLE"}}',
      );
      expect(classifyGeminiError(rejected)).toBe("other");
      expect(friendlyGeminiError(rejected)).toBe(
        "Gemini is unavailable right now. Try again in a moment.",
      );
      expect(classifyGeminiError(busy)).toBe("overloaded");
    });
  });

  it("round-trips a real tool call through chat()'s own agent loop — the one safe tool's execute function actually runs", async () => {
    const execute = vi.fn(async ({ query }: { query: string }) => ({
      query,
      matches: [{ filename: "cv.md", snippet: "Current salary: $120k" }],
    }));

    const searchProfileNotesTool = toolDefinition({
      name: "searchProfileNotes",
      description: "Search this profile's own notes for a query.",
      inputSchema: z.object({ query: z.string() }),
      outputSchema: z.object({
        query: z.string(),
        matches: z.array(z.object({ filename: z.string(), snippet: z.string() })),
      }),
    }).server(execute);

    const generateContentStream = vi.fn();
    // First call: the model decides to call the tool.
    generateContentStream.mockResolvedValueOnce(
      streamOf([
        {
          candidates: [
            {
              content: {
                parts: [
                  { functionCall: { name: "searchProfileNotes", args: { query: "salary" } } },
                ],
              },
              finishReason: "STOP",
            },
          ],
        },
      ]),
    );
    // Second call (after the engine executed the tool and appended its result): the final answer.
    generateContentStream.mockResolvedValueOnce(
      streamOf([
        {
          candidates: [
            { content: { parts: [{ text: "Your notes say $120k." }] }, finishReason: "STOP" },
          ],
        },
      ]),
    );

    const client: GeminiSdkClient = { models: { generateContentStream } };
    const adapter = new GeminiTextAdapter({ client }, "gemini-2.5-flash");

    const stream = chat({
      adapter,
      threadId: "t",
      tools: [searchProfileNotesTool],
      messages: [{ role: "user", content: "What is my salary figure?" }],
    });

    const eventTypes: string[] = [];
    let finalText = "";
    for await (const event of stream) {
      eventTypes.push(event.type);
      if (event.type === "TEXT_MESSAGE_CONTENT" && "delta" in event)
        finalText += String(event.delta);
    }

    // The tool's own execute function really ran, with the model's real (fake-model-supplied) arguments.
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith({ query: "salary" }, expect.anything());

    // The engine really made two upstream calls — one before, one after the tool executed.
    expect(generateContentStream).toHaveBeenCalledTimes(2);
    const secondCallContents = generateContentStream.mock.calls[1]?.[0]?.contents;
    expect(JSON.stringify(secondCallContents)).toContain("functionResponse");

    // The full round trip is visible on the event stream too.
    expect(eventTypes).toContain("TOOL_CALL_START");
    expect(eventTypes).toContain("TOOL_CALL_END");
    expect(finalText).toBe("Your notes say $120k.");

    // The first call advertised the tool to Gemini in its own documented shape.
    const firstCallTools = generateContentStream.mock.calls[0]?.[0]?.config?.tools;
    expect(firstCallTools?.[0]?.functionDeclarations?.[0]?.name).toBe("searchProfileNotes");
  });

  it("reports the token usage carried on the LAST chunk that has one (Gemini's counts are cumulative)", async () => {
    const generateContentStream = vi.fn(async (_params: GeminiGenerateContentParams) =>
      streamOf([
        {
          candidates: [{ content: { parts: [{ text: "The " }] } }],
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1, totalTokenCount: 6 },
        },
        {
          candidates: [{ content: { parts: [{ text: "answer is 42." }] }, finishReason: "STOP" }],
          usageMetadata: {
            promptTokenCount: 5,
            candidatesTokenCount: 4,
            totalTokenCount: 9,
            cachedContentTokenCount: 2,
          },
        },
      ]),
    );
    const client: GeminiSdkClient = { models: { generateContentStream } };
    const adapter = new GeminiTextAdapter({ client }, "gemini-2.5-flash");

    const stream = chat({
      adapter,
      threadId: "t",
      systemPrompts: ["You are a helpful test assistant."],
      messages: [{ role: "user", content: "What is the answer?" }],
    });

    let runFinishedUsage: unknown;
    for await (const event of stream) {
      if (event.type === "RUN_FINISHED" && "usage" in event) runFinishedUsage = event.usage;
    }

    // `chat()`'s own async generator carries the adapter's `TokenUsage`
    // shape through as-is on this direct-consumption path (no normalization
    // to the AG-UI spec's array form happens here) — the counts from the
    // LAST chunk, not the sum of both.
    expect(runFinishedUsage).toEqual({
      promptTokens: 5,
      completionTokens: 4,
      totalTokens: 9,
      promptTokensDetails: { cachedTokens: 2 },
    });
  });

  it("bills thinking tokens as output and reports them as reasoning (ADR-0041)", async () => {
    const generateContentStream = vi.fn(async (_params: GeminiGenerateContentParams) =>
      streamOf([
        {
          candidates: [{ content: { parts: [{ text: "42." }] }, finishReason: "STOP" }],
          usageMetadata: {
            promptTokenCount: 100,
            candidatesTokenCount: 4,
            thoughtsTokenCount: 600,
            totalTokenCount: 704,
          },
        },
      ]),
    );
    const adapter = new GeminiTextAdapter(
      { client: { models: { generateContentStream } } },
      "gemini-3.8-flash",
    );

    let usage: unknown;
    for await (const event of chat({
      adapter,
      threadId: "t",
      messages: [{ role: "user", content: "hi" }],
    })) {
      if (event.type === "RUN_FINISHED" && "usage" in event) usage = event.usage;
    }

    expect(usage).toEqual({
      promptTokens: 100,
      completionTokens: 604,
      totalTokens: 704,
      completionTokensDetails: { reasoningTokens: 600 },
    });
  });

  it("carries no usage on RUN_FINISHED when no chunk ever reports usageMetadata", async () => {
    const generateContentStream = vi.fn(async (_params: GeminiGenerateContentParams) =>
      streamOf([{ candidates: [{ content: { parts: [{ text: "hi" }] }, finishReason: "STOP" }] }]),
    );
    const client: GeminiSdkClient = { models: { generateContentStream } };
    const adapter = new GeminiTextAdapter({ client }, "gemini-2.5-flash");

    const stream = chat({
      adapter,
      threadId: "t",
      systemPrompts: ["You are a helpful test assistant."],
      messages: [{ role: "user", content: "hi" }],
    });

    let sawRunFinished = false;
    for await (const event of stream) {
      if (event.type === "RUN_FINISHED") {
        sawRunFinished = true;
        expect("usage" in event ? event.usage : undefined).toBeUndefined();
      }
    }
    expect(sawRunFinished).toBe(true);
  });

  it("reports no usage at all when usageMetadata is missing totalTokenCount — never derives it from the other two", async () => {
    const generateContentStream = vi.fn(async (_params: GeminiGenerateContentParams) =>
      streamOf([
        {
          candidates: [{ content: { parts: [{ text: "hi" }] }, finishReason: "STOP" }],
          // `totalTokenCount` deliberately absent: Gemini's real total can
          // include thinking tokens billed separately from prompt +
          // candidates, so a summed total would be a fabricated number
          // presented as authoritative.
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 4 },
        },
      ]),
    );
    const client: GeminiSdkClient = { models: { generateContentStream } };
    const adapter = new GeminiTextAdapter({ client }, "gemini-2.5-flash");

    const stream = chat({
      adapter,
      threadId: "t",
      systemPrompts: ["You are a helpful test assistant."],
      messages: [{ role: "user", content: "hi" }],
    });

    let sawRunFinished = false;
    for await (const event of stream) {
      if (event.type === "RUN_FINISHED") {
        sawRunFinished = true;
        expect("usage" in event).toBe(false);
      }
    }
    expect(sawRunFinished).toBe(true);
  });
});

/**
 * A minimal `TextOptions` for driving `chatStream` directly, without
 * `chat()`: `chat()` drops every chunk once its own signal is aborted, so only
 * a direct call can see what the adapter itself yields after an abort.
 */
function directOptions(signal?: AbortSignal): TextOptions<Record<string, unknown>> {
  const noop = () => {};
  return {
    model: "gemini-3.5-flash",
    messages: [{ role: "user", content: "hi" }],
    logger: { request: noop, provider: noop, errors: noop },
    ...(signal ? { request: { signal } } : {}),
  } as unknown as TextOptions<Record<string, unknown>>;
}

describe("GeminiTextAdapter — abort (spec D1)", () => {
  afterEach(() => clearSinks());

  it("hands the request's abort signal to generateContentStream", async () => {
    const generateContentStream = vi.fn(async (_params: GeminiGenerateContentParams) =>
      streamOf([{ candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] }]),
    );
    const adapter = new GeminiTextAdapter(
      { client: { models: { generateContentStream } } },
      "gemini-3.5-flash",
    );
    const controller = new AbortController();

    const stream = chat({
      adapter,
      threadId: "t",
      messages: [{ role: "user", content: "hi" }],
      abortController: controller,
    });
    for await (const _event of stream) {
      // drain
    }

    const signal = generateContentStream.mock.calls[0]?.[0].config?.abortSignal;
    expect(signal).toBeInstanceOf(AbortSignal);
    controller.abort();
    expect(signal?.aborted).toBe(true);
  });

  it("yields nothing and logs no error when the stream fails because it was aborted", async () => {
    const records: LogRecord[] = [];
    registerSink({ name: "test", write: (record) => records.push(record) });
    const controller = new AbortController();
    const generateContentStream = vi.fn(async () =>
      (async function* (): AsyncGenerator<GeminiStreamChunk> {
        yield { candidates: [{ content: { parts: [{ text: "Use " }] } }] };
        controller.abort();
        throw new DOMException("This operation was aborted", "AbortError");
      })(),
    );
    const adapter = new GeminiTextAdapter(
      { client: { models: { generateContentStream } } },
      "gemini-3.5-flash",
    );

    const types: string[] = [];
    for await (const chunk of adapter.chatStream(directOptions(controller.signal))) {
      types.push(chunk.type);
    }

    expect(types).not.toContain("RUN_ERROR");
    expect(types).not.toContain("RUN_FINISHED");
    expect(adapter.lastFailure).toBeNull();
    expect(records.filter((record) => record.level === "error")).toEqual([]);
  });

  it("stops between chunks once aborted, even if the SDK keeps delivering", async () => {
    const controller = new AbortController();
    const generateContentStream = vi.fn(async () =>
      (async function* (): AsyncGenerator<GeminiStreamChunk> {
        yield { candidates: [{ content: { parts: [{ text: "one " }] } }] };
        controller.abort();
        yield { candidates: [{ content: { parts: [{ text: "two" }] }, finishReason: "STOP" }] };
      })(),
    );
    const adapter = new GeminiTextAdapter(
      { client: { models: { generateContentStream } } },
      "gemini-3.5-flash",
    );

    const deltas: string[] = [];
    const types: string[] = [];
    for await (const chunk of adapter.chatStream(directOptions(controller.signal))) {
      types.push(chunk.type);
      if (chunk.type === "TEXT_MESSAGE_CONTENT") deltas.push(String(chunk.delta));
    }

    expect(deltas).toEqual(["one "]);
    expect(types).not.toContain("RUN_FINISHED");
  });
});

describe("GeminiTextAdapter — how a response ended (ADR-0034 D3)", () => {
  afterEach(() => clearSinks());

  async function run(chunks: GeminiStreamChunk[]) {
    const adapter = new GeminiTextAdapter(
      { client: { models: { generateContentStream: async () => streamOf(chunks) } } },
      "gemini-3.5-flash",
    );
    const events: Array<Record<string, unknown>> = [];
    for await (const chunk of adapter.chatStream(directOptions())) {
      events.push(chunk as unknown as Record<string, unknown>);
    }
    return { adapter, events };
  }

  it("reports MAX_TOKENS as finishReason length", async () => {
    const { events } = await run([
      { candidates: [{ content: { parts: [{ text: "A long" }] }, finishReason: "MAX_TOKENS" }] },
    ]);

    expect(events.find((event) => event.type === "RUN_FINISHED")).toMatchObject({
      finishReason: "length",
    });
  });

  it("reports a SAFETY stop with no text as a blocked RUN_ERROR, not a finished run", async () => {
    const { adapter, events } = await run([
      { candidates: [{ content: { parts: [] }, finishReason: "SAFETY" }] },
    ]);

    expect(events.find((event) => event.type === "RUN_FINISHED")).toBeUndefined();
    expect(events.find((event) => event.type === "RUN_ERROR")).toMatchObject({
      code: "blocked",
      message: "The provider declined to answer this request.",
    });
    expect(adapter.lastFailure).toBe("blocked");
  });

  it("reports a blocked prompt (promptFeedback, no candidates) as blocked", async () => {
    const { adapter, events } = await run([{ promptFeedback: { blockReason: "SAFETY" } }]);

    expect(events.find((event) => event.type === "RUN_ERROR")).toMatchObject({ code: "blocked" });
    expect(adapter.lastFailure).toBe("blocked");
  });

  it("keeps text that arrived before a block as a finished answer, and logs the block", async () => {
    const records: LogRecord[] = [];
    registerSink({ name: "test", write: (record) => records.push(record) });

    const { events } = await run([
      { candidates: [{ content: { parts: [{ text: "Partly " }] } }] },
      { candidates: [{ content: { parts: [] }, finishReason: "RECITATION" }] },
    ]);

    expect(events.find((event) => event.type === "RUN_FINISHED")).toMatchObject({
      finishReason: "stop",
    });
    expect(records.map((record) => record.event)).toContain("provider.blocked_mid_answer");
  });
});

describe("geminiThinkingLevel (ADR-0039, ADR-0040)", () => {
  it("passes low, medium and high through to a Gemini 3 Flash model", () => {
    expect(geminiThinkingLevel("gemini-3.8-flash", "low")).toBe("low");
    expect(geminiThinkingLevel("gemini-3.8-flash", "medium")).toBe("medium");
    expect(geminiThinkingLevel("gemini-3.8-flash", "high")).toBe("high");
  });

  it("sends nothing when no effort was asked for", () => {
    expect(geminiThinkingLevel("gemini-3.8-flash", undefined)).toBeUndefined();
  });

  it("sends nothing to Flash-Lite at low (its default is already minimal) and the level above it", () => {
    expect(geminiThinkingLevel("gemini-3.5-flash-lite", "low")).toBeUndefined();
    expect(geminiThinkingLevel("gemini-3.5-flash-lite", "medium")).toBe("medium");
    expect(geminiThinkingLevel("gemini-3.5-flash-lite", "high")).toBe("high");
  });

  it("sends nothing to Gemini 1.x and 2.x models, which reject thinkingLevel", () => {
    expect(geminiThinkingLevel("gemini-2.5-flash", "high")).toBeUndefined();
    expect(geminiThinkingLevel("gemini-2.5-pro", "low")).toBeUndefined();
    expect(geminiThinkingLevel("gemini-1.5-pro", "medium")).toBeUndefined();
  });
});

describe("GeminiTextAdapter, thinking parts (spec 2026-10-13, D8)", () => {
  const searchTool = () =>
    toolDefinition({
      name: "searchProfileNotes",
      description: "Search this profile's own notes for a query.",
      inputSchema: z.object({ query: z.string() }),
      outputSchema: z.object({ matches: z.array(z.string()) }),
    }).server(async () => ({ matches: ["Current salary: $120k"] }));

  async function runToEnd(stream: AsyncIterable<{ type: string; delta?: unknown }>) {
    let text = "";
    for await (const event of stream) {
      if (event.type === "TEXT_MESSAGE_CONTENT") text += String(event.delta);
    }
    return text;
  }

  it("never lets a thought: true part reach the answer", async () => {
    const generateContentStream = vi.fn(async () =>
      streamOf([
        {
          candidates: [
            { content: { parts: [{ text: "Let me think about hooks first.", thought: true }] } },
          ],
        },
        {
          candidates: [
            {
              content: { parts: [{ text: "Use useEffect.", thoughtSignature: "sig-text" }] },
              finishReason: "STOP",
            },
          ],
        },
      ]),
    );
    const adapter = new GeminiTextAdapter(
      { client: { models: { generateContentStream } } },
      "gemini-3.8-flash",
    );

    const text = await runToEnd(
      chat({ adapter, threadId: "t", messages: [{ role: "user", content: "hi" }] }),
    );

    expect(text).toBe("Use useEffect.");
  });

  it("replays the thoughtSignature of a streamed function call on the follow-up request", async () => {
    const generateContentStream = vi.fn();
    generateContentStream.mockResolvedValueOnce(
      streamOf([
        {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: { name: "searchProfileNotes", args: { query: "salary" } },
                    thoughtSignature: "sig-call-1",
                  },
                ],
              },
              finishReason: "STOP",
            },
          ],
        },
      ]),
    );
    generateContentStream.mockResolvedValueOnce(
      streamOf([
        {
          candidates: [{ content: { parts: [{ text: "It says $120k." }] }, finishReason: "STOP" }],
        },
      ]),
    );
    const adapter = new GeminiTextAdapter(
      { client: { models: { generateContentStream } } },
      "gemini-3.8-flash",
    );

    const text = await runToEnd(
      chat({
        adapter,
        threadId: "t",
        tools: [searchTool()],
        messages: [{ role: "user", content: "What is my salary?" }],
      }),
    );

    expect(text).toBe("It says $120k.");
    const secondRequest = generateContentStream.mock.calls[1]?.[0] as GeminiGenerateContentParams;
    const replayedCall = secondRequest.contents
      .flatMap((content) => content.parts)
      .find((part) => part.functionCall);
    expect(replayedCall?.functionCall?.name).toBe("searchProfileNotes");
    expect(replayedCall?.thoughtSignature).toBe("sig-call-1");
  });

  it("keeps each call's own signature when the model calls the tool in two successive turns", async () => {
    const callPart = (query: string, thoughtSignature: string) => ({
      candidates: [
        {
          content: {
            parts: [
              { functionCall: { name: "searchProfileNotes", args: { query } }, thoughtSignature },
            ],
          },
          finishReason: "STOP",
        },
      ],
    });
    const generateContentStream = vi.fn();
    generateContentStream.mockResolvedValueOnce(streamOf([callPart("salary", "sig-A")]));
    generateContentStream.mockResolvedValueOnce(streamOf([callPart("title", "sig-B")]));
    generateContentStream.mockResolvedValueOnce(
      streamOf([
        { candidates: [{ content: { parts: [{ text: "Done." }] }, finishReason: "STOP" }] },
      ]),
    );
    const adapter = new GeminiTextAdapter(
      { client: { models: { generateContentStream } } },
      "gemini-3.8-flash",
    );

    await runToEnd(
      chat({
        adapter,
        threadId: "t",
        tools: [searchTool()],
        messages: [{ role: "user", content: "hi" }],
      }),
    );

    const thirdRequest = generateContentStream.mock.calls[2]?.[0] as GeminiGenerateContentParams;
    const signatures = thirdRequest.contents
      .flatMap((content) => content.parts)
      .filter((part) => part.functionCall)
      .map((part) => part.thoughtSignature);
    expect(signatures).toEqual(["sig-A", "sig-B"]);
  });
});
