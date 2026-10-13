import type { AnyTextAdapter } from "@tanstack/ai";
import {
  createAnthropicChatWithClient,
  type AnthropicMessagesClient,
} from "@tanstack/ai-anthropic";
import { describe, expect, it } from "vitest";
import {
  ANTHROPIC_KEY_TEST_MAX_TOKENS,
  verifyAnthropicKey,
  verifyAnthropicKeyChain,
} from "./verify-anthropic-key";

type Create = AnthropicMessagesClient["beta"]["messages"]["create"];

/** The real `@tanstack/ai-anthropic` adapter over a fake Messages client, so no key reaches Anthropic. */
function adapterOver(
  create: (params: Record<string, unknown>) => Promise<unknown>,
): AnyTextAdapter {
  return createAnthropicChatWithClient("claude-sonnet-5-5", {
    beta: { messages: { create: create as unknown as Create } },
  });
}

function streamEnding(stopReason: string, text = "ok") {
  return (async function* () {
    yield { type: "message_start", message: { id: "msg", usage: { input_tokens: 5 } } };
    if (text) {
      yield { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } };
      yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } };
      yield { type: "content_block_stop", index: 0 };
    }
    yield {
      type: "message_delta",
      delta: { stop_reason: stopReason },
      usage: { output_tokens: 1 },
    };
    yield { type: "message_stop" };
  })();
}

describe("verifyAnthropicKey (ADR-0031)", () => {
  it("makes one small call and reports the model on success", async () => {
    const requests: Array<Record<string, unknown>> = [];
    const result = await verifyAnthropicKey(
      adapterOver(async (params) => {
        requests.push(params);
        return streamEnding("end_turn");
      }),
      "claude-sonnet-5-5",
    );

    expect(result).toEqual({ ok: true, model: "claude-sonnet-5-5" });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      max_tokens: ANTHROPIC_KEY_TEST_MAX_TOKENS,
      output_config: { effort: "low" },
    });
  });

  it("counts a reply cut off after some text as a working key", async () => {
    const result = await verifyAnthropicKey(
      adapterOver(async () => streamEnding("max_tokens")),
      "claude-sonnet-5-5",
    );

    expect(result).toEqual({ ok: true, model: "claude-sonnet-5-5" });
  });

  it("fails, saying so, when max_tokens cuts the model off before any text (thinking ate the room)", async () => {
    const result = await verifyAnthropicKey(
      adapterOver(async () => streamEnding("max_tokens", "")),
      "claude-sonnet-5-5",
    );

    expect(result).toEqual({
      ok: false,
      message: "The key works, but the model ran out of room before answering.",
    });
  });

  it("fails when the model ends its turn with no text at all", async () => {
    const result = await verifyAnthropicKey(
      adapterOver(async () => streamEnding("end_turn", "")),
      "claude-sonnet-5-5",
    );

    expect(result.ok).toBe(false);
  });

  it("gives the thinking budget real room: the ceiling is 1024 tokens", () => {
    expect(ANTHROPIC_KEY_TEST_MAX_TOKENS).toBe(1024);
  });

  it("shows Anthropic's own message when the key is refused", async () => {
    const result = await verifyAnthropicKey(
      adapterOver(async () => {
        throw Object.assign(
          new Error(
            '401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
          ),
          { status: 401 },
        );
      }),
      "claude-sonnet-5-5",
    );

    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain("invalid x-api-key");
  });
});

describe("verifyAnthropicKeyChain (spec 2026-10-13, D11)", () => {
  it("tests Sonnet and Haiku, and shows a failing Haiku as a warning", async () => {
    const models: string[] = [];
    const result = await verifyAnthropicKeyChain((model) => {
      models.push(model);
      return createAnthropicChatWithClient("claude-sonnet-5-5", {
        beta: {
          messages: {
            create: (async () => {
              if (model === "claude-haiku-5-5") {
                throw Object.assign(new Error("529 overloaded_error"), { status: 529 });
              }
              return streamEnding("end_turn");
            }) as unknown as Create,
          },
        },
      });
    });

    expect(models.sort()).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5"]);
    expect(result).toMatchObject({
      ok: true,
      model: "claude-sonnet-5-5",
      models: ["claude-sonnet-5-5", "claude-haiku-5-5"],
      warnings: [{ model: "claude-haiku-5-5" }],
    });
  });
});
