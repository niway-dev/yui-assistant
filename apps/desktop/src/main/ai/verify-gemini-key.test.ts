import { describe, expect, it, vi } from "vitest";
import type { GeminiSdkClient, GeminiStreamChunk } from "./gemini-sdk-types";
import {
  GEMINI_KEY_TEST_TIMEOUT_MS,
  verifyGeminiKey,
  verifyGeminiKeyChain,
} from "./verify-gemini-key";

function clientThat(behaviour: () => Promise<AsyncIterable<GeminiStreamChunk>>): GeminiSdkClient {
  return { models: { generateContentStream: behaviour } };
}

async function* chunks(...texts: string[]): AsyncIterable<GeminiStreamChunk> {
  for (const text of texts) yield { candidates: [{ content: { parts: [{ text }] } }] };
}

describe("verifyGeminiKey", () => {
  it("reports ok, naming the model, when one minimal call streams back", async () => {
    const client = clientThat(async () => chunks("ok"));
    await expect(verifyGeminiKey(client, "gemini-2.5-flash")).resolves.toEqual({
      ok: true,
      model: "gemini-2.5-flash",
    });
  });

  it("fails when the stream ends without any visible text, instead of calling the key fine", async () => {
    const client = clientThat(async () => chunks());
    await expect(verifyGeminiKey(client, "gemini-3.8-flash")).resolves.toEqual({
      ok: false,
      message: "Gemini accepted the key but returned no answer.",
    });
  });

  it("does not count thinking text as an answer", async () => {
    async function* onlyThoughts(): AsyncIterable<GeminiStreamChunk> {
      yield { candidates: [{ content: { parts: [{ text: "hmm", thought: true }] } }] };
    }
    const client = clientThat(async () => onlyThoughts());
    const result = await verifyGeminiKey(client, "gemini-3.8-flash");
    expect(result.ok).toBe(false);
  });

  it("says the model ran out of room when MAX_TOKENS cut it off before any text", async () => {
    async function* truncated(): AsyncIterable<GeminiStreamChunk> {
      yield { candidates: [{ content: { parts: [] }, finishReason: "MAX_TOKENS" }] };
    }
    const client = clientThat(async () => truncated());
    await expect(verifyGeminiKey(client, "gemini-3.8-flash")).resolves.toEqual({
      ok: false,
      message: "The key works, but the model ran out of room before answering.",
    });
  });

  it("reports Google's own message when opening the stream fails", async () => {
    const client = clientThat(async () => {
      throw new Error("API key not valid. Please pass a valid API key.");
    });
    await expect(verifyGeminiKey(client, "gemini-2.5-flash")).resolves.toEqual({
      ok: false,
      message: "API key not valid. Please pass a valid API key.",
    });
  });

  it("reports a failure that only surfaces while reading the stream", async () => {
    async function* failsMidway(): AsyncIterable<GeminiStreamChunk> {
      yield { candidates: [] };
      throw new Error("quota exceeded");
    }
    const client = clientThat(async () => failsMidway());
    await expect(verifyGeminiKey(client, "gemini-2.5-flash")).resolves.toEqual({
      ok: false,
      message: "quota exceeded",
    });
  });
});

for (const stage of ["opening", "reading"] as const) {
  it(`times out and aborts when ${stage} stalls`, async () => {
    vi.useFakeTimers();
    try {
      const generateContentStream = vi.fn(async () => {
        if (stage === "opening") return new Promise<AsyncIterable<GeminiStreamChunk>>(() => {});
        return (async function* () {
          yield { candidates: [] };
          await new Promise(() => {});
        })();
      });
      const client: GeminiSdkClient = { models: { generateContentStream } };
      const result = verifyGeminiKey(client, "gemini-2.5-flash");
      await vi.advanceTimersByTimeAsync(GEMINI_KEY_TEST_TIMEOUT_MS);
      await expect(result).resolves.toEqual({
        ok: false,
        message: "Gemini key test timed out. Please try again.",
      });
      const call = (
        generateContentStream.mock.calls as unknown as [
          import("./gemini-sdk-types").GeminiGenerateContentParams,
        ][]
      )[0][0];
      expect(call.config?.abortSignal?.aborted).toBe(true);
      expect(call.config?.maxOutputTokens).toBe(1024);
      expect(call.config?.thinkingConfig?.thinkingLevel).toBe("low");
    } finally {
      vi.useRealTimers();
    }
  });
}

describe("verifyGeminiKeyChain (spec 2026-10-13, D11)", () => {
  function chainClient(behaviour: (model: string) => Promise<AsyncIterable<GeminiStreamChunk>>) {
    const models: string[] = [];
    const client: GeminiSdkClient = {
      models: {
        generateContentStream: async (params) => {
          models.push(params.model);
          return behaviour(params.model);
        },
      },
    };
    return { client, models };
  }

  it("tests every model in the chain and lists them", async () => {
    const { client, models } = chainClient(async () => chunks("ok"));

    const result = await verifyGeminiKeyChain(client);

    expect(models).toEqual(["gemini-3.8-flash", "gemini-3.5-flash-lite"]);
    expect(result).toEqual({
      ok: true,
      model: "gemini-3.8-flash",
      models: ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
    });
  });

  it("shows a failing fallback as a warning, not a failure", async () => {
    const { client } = chainClient(async (model) => {
      if (model === "gemini-3.5-flash-lite") throw new Error("503 UNAVAILABLE");
      return chunks("ok");
    });

    const result = await verifyGeminiKeyChain(client);

    expect(result).toEqual({
      ok: true,
      model: "gemini-3.8-flash",
      models: ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
      warnings: [{ model: "gemini-3.5-flash-lite", message: "503 UNAVAILABLE" }],
    });
  });

  it("fails with the default model's own message when it fails, whatever the fallback does", async () => {
    const { client } = chainClient(async (model) => {
      if (model === "gemini-3.8-flash") throw new Error("API key not valid.");
      return chunks("ok");
    });

    await expect(verifyGeminiKeyChain(client)).resolves.toEqual({
      ok: false,
      message: "API key not valid.",
    });
  });
});
