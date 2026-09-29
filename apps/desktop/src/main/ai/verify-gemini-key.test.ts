import { describe, expect, it, vi } from "vitest";
import type { GeminiSdkClient, GeminiStreamChunk } from "./gemini-sdk-types";
import { GEMINI_KEY_TEST_TIMEOUT_MS, verifyGeminiKey } from "./verify-gemini-key";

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
      expect(call.config?.maxOutputTokens).toBe(256);
      expect(call.config?.thinkingConfig?.thinkingLevel).toBe("low");
    } finally {
      vi.useRealTimers();
    }
  });
}
