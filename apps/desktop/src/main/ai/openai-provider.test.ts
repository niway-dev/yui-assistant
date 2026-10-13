import { collectProviderResponse } from "@invisible-assistant/overlay-core/provider-port";
import type { AnyTextAdapter, TextOptions } from "@tanstack/ai";
import { EventType } from "@tanstack/ai";
import { describe, expect, it } from "vitest";
import { classifyOpenaiError, createOpenaiProvider, friendlyOpenaiError } from "./openai-provider";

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
