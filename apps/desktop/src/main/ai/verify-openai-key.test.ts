import type { AnyTextAdapter, TextOptions } from "@tanstack/ai";
import { EventType } from "@tanstack/ai";
import { describe, expect, it } from "vitest";
import { verifyOpenaiKey, verifyOpenaiKeyChain } from "./verify-openai-key";

type Step = { answer: string } | { error: string };

/** A stand-in for `@tanstack/ai-openai`'s adapter: answers or fails per model. */
function adapterFor(model: string, step: Step): AnyTextAdapter {
  return {
    kind: "text",
    name: "openai",
    model,
    async *chatStream(_options: TextOptions<Record<string, unknown>>) {
      const base = { runId: "r", threadId: "t", model, timestamp: Date.now() };
      if ("error" in step) {
        yield {
          ...base,
          type: EventType.RUN_ERROR,
          message: step.error,
          error: { message: step.error },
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
      yield { ...base, type: EventType.RUN_FINISHED, finishReason: "stop" };
    },
    structuredOutput: () => {
      throw new Error("unused");
    },
  } as unknown as AnyTextAdapter;
}

describe("verifyOpenaiKey", () => {
  it("reports ok, naming the model, when visible text comes back", async () => {
    await expect(
      verifyOpenaiKey(adapterFor("gpt-6.1-sol", { answer: "ok" }), "gpt-6.1-sol"),
    ).resolves.toEqual({
      ok: true,
      model: "gpt-6.1-sol",
    });
  });

  it("fails when the model finishes without any visible text", async () => {
    const result = await verifyOpenaiKey(adapterFor("gpt-6.1-sol", { answer: "" }), "gpt-6.1-sol");
    expect(result).toEqual({
      ok: false,
      message: "OpenAI accepted the key but returned no answer.",
    });
  });

  it("shows OpenAI's own message when the key is refused", async () => {
    const result = await verifyOpenaiKey(
      adapterFor("gpt-6.1-sol", { error: "Incorrect API key provided: sk-abc***" }),
      "gpt-6.1-sol",
    );
    expect(result).toEqual({ ok: false, message: "Incorrect API key provided: sk-abc***" });
  });
});

describe("verifyOpenaiKeyChain (spec 2026-10-13, D11)", () => {
  it("tests Sol and Luna, listing both, and shows a failing Luna as a warning", async () => {
    const result = await verifyOpenaiKeyChain((model) =>
      adapterFor(model, model === "gpt-6-luna" ? { error: "503 overloaded" } : { answer: "ok" }),
    );

    expect(result).toEqual({
      ok: true,
      model: "gpt-6.1-sol",
      models: ["gpt-6.1-sol", "gpt-6-luna"],
      warnings: [{ model: "gpt-6-luna", message: "503 overloaded" }],
    });
  });

  it("fails with the default model's message when the default fails", async () => {
    const result = await verifyOpenaiKeyChain((model) =>
      adapterFor(model, model === "gpt-6.1-sol" ? { error: "invalid key" } : { answer: "ok" }),
    );
    expect(result).toEqual({ ok: false, message: "invalid key" });
  });
});
