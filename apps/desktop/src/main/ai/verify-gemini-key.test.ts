import { describe, expect, it } from "vitest";
import type { GeminiSdkClient, GeminiStreamChunk } from "./gemini-sdk-types";
import { verifyGeminiKey } from "./verify-gemini-key";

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
