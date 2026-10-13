import type { AnyTextAdapter } from "@tanstack/ai";
import {
  createAnthropicChatWithClient,
  type AnthropicMessagesClient,
} from "@tanstack/ai-anthropic";
import { describe, expect, it } from "vitest";
import { ANTHROPIC_KEY_TEST_MAX_TOKENS, verifyAnthropicKey } from "./verify-anthropic-key";

type Create = AnthropicMessagesClient["beta"]["messages"]["create"];

/** The real `@tanstack/ai-anthropic` adapter over a fake Messages client, so no key reaches Anthropic. */
function adapterOver(
  create: (params: Record<string, unknown>) => Promise<unknown>,
): AnyTextAdapter {
  return createAnthropicChatWithClient("claude-sonnet-5-5", {
    beta: { messages: { create: create as unknown as Create } },
  });
}

function streamEnding(stopReason: string) {
  return (async function* () {
    yield { type: "message_start", message: { id: "msg", usage: { input_tokens: 5 } } };
    yield { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } };
    yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } };
    yield { type: "content_block_stop", index: 0 };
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

  it("counts a reply cut off at the tiny ceiling as a working key", async () => {
    const result = await verifyAnthropicKey(
      adapterOver(async () => streamEnding("max_tokens")),
      "claude-sonnet-5-5",
    );

    expect(result).toEqual({ ok: true, model: "claude-sonnet-5-5" });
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
