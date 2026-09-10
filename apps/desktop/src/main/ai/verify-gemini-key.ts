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
          maxOutputTokens: 8,
          thinkingConfig: { thinkingBudget: 0 },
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
