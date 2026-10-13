import { collectProviderResponse } from "@invisible-assistant/overlay-core/provider-port";
import type { AnyTextAdapter, TextOptions } from "@tanstack/ai";
import { EventType } from "@tanstack/ai";
import { describe, expect, it } from "vitest";
import { BLOCKED_ANSWER_MESSAGE, EMPTY_ANSWER_MESSAGE } from "./answer-messages";
import {
  OPENAI_FRIENDLY_MESSAGES,
  classifyOpenaiError,
  createOpenaiProvider,
  friendlyOpenaiError,
} from "./openai-provider";

type Script = { answer: string } | { error: string; code?: string };

/**
 * A stand-in for `@tanstack/ai-openai`'s adapter: answers or fails per model,
 * and records the model options each call received.
 */
function fakeAdapters(script: Record<string, Script>) {
  const calls: Array<{ model: string; modelOptions: unknown }> = [];
  const createAdapter = (model: string): AnyTextAdapter =>
    ({
      kind: "text",
      name: "openai",
      model,
      async *chatStream(options: TextOptions<Record<string, unknown>>) {
        calls.push({ model, modelOptions: options.modelOptions });
        const step = script[model] ?? { error: "unscripted model", code: "model_not_found" };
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
        yield { ...base, type: EventType.TEXT_MESSAGE_START, messageId: "m", role: "assistant" };
        yield {
          ...base,
          type: EventType.TEXT_MESSAGE_CONTENT,
          messageId: "m",
          delta: step.answer,
          content: step.answer,
        };
        yield { ...base, type: EventType.TEXT_MESSAGE_END, messageId: "m" };
        yield { ...base, type: EventType.RUN_FINISHED, finishReason: "stop" };
      },
      structuredOutput: () => {
        throw new Error("unused");
      },
    }) as unknown as AnyTextAdapter;
  return { createAdapter, calls };
}

const request = {
  model: "gpt-6-sol",
  systemPrompt: "instructions",
  messages: [{ role: "user" as const, content: "How do you fetch in React?" }],
  reasoningEffort: "low" as const,
};

function provider(createAdapter: (model: string) => AnyTextAdapter) {
  return createOpenaiProvider({
    apiKey: "sk-unused",
    profilesRoot: "/profiles",
    profileSlug: "interview",
    withProfileNotesTool: false,
    createAdapter,
  });
}

describe("createOpenaiProvider (ADR-0030)", () => {
  it("passes high through as reasoning.effort (ADR-0040)", async () => {
    const { createAdapter, calls } = fakeAdapters({ "gpt-6-sol": { answer: "deep" } });

    await collectProviderResponse(
      provider(createAdapter).sendToProvider({ ...request, reasoningEffort: "high" }),
    );

    expect(calls[0]?.modelOptions).toEqual({ reasoning: { effort: "high" } });
  });

  it("answers on Sol and passes the reasoning effort through", async () => {
    const { createAdapter, calls } = fakeAdapters({
      "gpt-6-sol": { answer: "Use fetch in useEffect." },
    });

    const response = await collectProviderResponse(provider(createAdapter).sendToProvider(request));

    expect(response.text).toBe("Use fetch in useEffect.");
    expect(calls).toEqual([{ model: "gpt-6-sol", modelOptions: { reasoning: { effort: "low" } } }]);
  });

  it("answers from Luna when Sol is overloaded", async () => {
    const { createAdapter, calls } = fakeAdapters({
      "gpt-6-sol": {
        error: "The server is overloaded. Please try again later.",
        code: "server_error",
      },
      "gpt-6-luna": { answer: "answered by Luna" },
    });

    const response = await collectProviderResponse(provider(createAdapter).sendToProvider(request));

    expect(response.text).toBe("answered by Luna");
    expect(calls.map((c) => c.model)).toEqual(["gpt-6-sol", "gpt-6-luna"]);
  });

  it("shows a friendly sentence, never OpenAI's raw message, and does not retry a bad key", async () => {
    const { createAdapter, calls } = fakeAdapters({
      "gpt-6-sol": { error: "Incorrect API key provided: sk-abc***", code: "invalid_api_key" },
    });

    await expect(
      collectProviderResponse(provider(createAdapter).sendToProvider(request)),
    ).rejects.toThrow("OpenAI rejected the API key. Check it in Settings.");
    expect(calls.map((c) => c.model)).toEqual(["gpt-6-sol"]);
  });
});

describe("classifyOpenaiError / friendlyOpenaiError", () => {
  it("tells model-level failures apart from ones every model would share", () => {
    expect(classifyOpenaiError("Rate limit reached", "rate_limit_exceeded")).toBe("rate-limited");
    expect(classifyOpenaiError("The model `gpt-9` does not exist", "model_not_found")).toBe(
      "retired",
    );
    expect(classifyOpenaiError("The server is overloaded", "server_error")).toBe("overloaded");
    expect(classifyOpenaiError("Incorrect API key provided", "invalid_api_key")).toBe("other");
  });

  it("treats an exhausted account quota as shared by every model, with its own message", () => {
    const message = "You exceeded your current quota, please check your plan and billing details.";
    expect(classifyOpenaiError(message, "insufficient_quota")).toBe("other");
    expect(friendlyOpenaiError("other", message, "insufficient_quota")).toBe(
      "OpenAI says this account is out of credit. Check billing at platform.openai.com.",
    );
  });

  it("does not retry the next model when the account is out of credit", async () => {
    const { createAdapter, calls } = fakeAdapters({
      "gpt-6-sol": { error: "You exceeded your current quota.", code: "insufficient_quota" },
      "gpt-6-luna": { answer: "should not be reached" },
    });

    await expect(
      collectProviderResponse(provider(createAdapter).sendToProvider(request)),
    ).rejects.toThrow(
      "OpenAI says this account is out of credit. Check billing at platform.openai.com.",
    );
    expect(calls.map((c) => c.model)).toEqual(["gpt-6-sol"]);
  });

  it("still moves to the next model on an ordinary per-model rate limit", () => {
    expect(classifyOpenaiError("Rate limit reached for gpt-6-sol", "rate_limit_exceeded")).toBe(
      "rate-limited",
    );
  });

  it("never offers 'try again' for a model that does not exist", () => {
    expect(friendlyOpenaiError("retired", "does not exist", "model_not_found")).toBe(
      "This OpenAI model is not available. Update the app to use a current model.",
    );
  });
});

/** Spec D9: classifiers read codes, never a word somewhere in the prose. */
describe("classifyOpenaiError reads codes, not prose (spec D9)", () => {
  it.each([
    ["400 Invalid input: you exceeded the quota of tools", "400"],
    ["400 The request timeout parameter is invalid", "400"],
    ["400 Value 500 is not a valid max_output_tokens", "400"],
    ["The model said it was not found in the prompt", "invalid_request_error"],
  ])("reads a 400/invalid request as other, even when it says %j", (message, code) => {
    expect(classifyOpenaiError(message, code)).toBe("other");
  });

  it("reads the HTTP status the SDK puts at the start of the message when no code came", () => {
    expect(classifyOpenaiError("429 You exceeded your current quota", undefined)).toBe(
      "rate-limited",
    );
    expect(classifyOpenaiError("503 Service Unavailable", undefined)).toBe("overloaded");
  });

  it("does not read a bare word anywhere in the message as a failure kind", () => {
    expect(classifyOpenaiError("Something about a quota and a timeout happened", undefined)).toBe(
      "other",
    );
  });
});

/** Spec I6: whatever OpenAI says, only a product sentence reaches the person. */
describe("OpenAI errors reach the person only as product sentences (spec I6)", () => {
  const FRIENDLY = new Set([
    ...OPENAI_FRIENDLY_MESSAGES,
    EMPTY_ANSWER_MESSAGE,
    BLOCKED_ANSWER_MESSAGE,
  ]);

  it.each([
    ["400 Invalid prompt: contains forbidden <script>", "400"],
    ["401 Incorrect API key provided: sk-abc", "invalid_api_key"],
    ["429 You exceeded your current quota", "insufficient_quota"],
    ["Rate limit reached for gpt-6-sol", "rate_limit_exceeded"],
    ["The model `gpt-6-sol` does not exist", "model_not_found"],
    ["The server had an error while processing your request", "server_error"],
    ["fetch failed: ECONNRESET 10.0.0.1", undefined],
    ['{"error":{"message":"weird raw payload"}}', undefined],
  ])("turns %j into a friendly sentence", async (message, code) => {
    const { createAdapter } = fakeAdapters({
      "gpt-6-sol": { error: message, ...(code ? { code } : {}) },
      "gpt-6-luna": { error: message, ...(code ? { code } : {}) },
    });

    const shown: string[] = [];
    for await (const event of provider(createAdapter).sendToProvider(request)) {
      if (event.type === "error") shown.push(event.message);
    }

    expect(shown).toHaveLength(1);
    expect(FRIENDLY.has(shown[0]!)).toBe(true);
  });
});
