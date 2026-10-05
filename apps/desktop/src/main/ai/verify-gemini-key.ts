import type { GeminiKeyVerification } from "@shared/types/credentials";
import type { GeminiSdkClient } from "./gemini-sdk-types";

export const GEMINI_KEY_TEST_TIMEOUT_MS = 15_000;

/** One bounded real request, using an injected client to keep tests offline. */
export async function verifyGeminiKey(
  client: GeminiSdkClient,
  model: string,
): Promise<GeminiKeyVerification> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error("Gemini key test timed out. Please try again."));
      controller.abort();
    }, GEMINI_KEY_TEST_TIMEOUT_MS);
  });
  try {
    const request = async (): Promise<void> => {
      const stream = await client.models.generateContentStream({
        model,
        contents: [{ role: "user", parts: [{ text: "Reply with the single word: ok" }] }],
        config: {
          abortSignal: controller.signal,
          // Gemini 3 (the default model since 2026-09-25) meters thinking as
          // output and has no "off" setting — `minimal` is rejected outright,
          // so `low` is the floor, and the cap has to leave room for it or
          // every key test truncates before the model says anything. Neither
          // bound is a correctness condition: this call proves the key
          // reaches the model, and reads nothing out of the response.
          maxOutputTokens: 256,
          thinkingConfig: { thinkingLevel: "low" },
        },
      });
      for await (const _chunk of stream) {
        void _chunk;
      }
    };
    await Promise.race([request(), deadline]);
    return { ok: true, model };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}
