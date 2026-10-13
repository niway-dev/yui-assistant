import {
  DEFAULT_GEMINI_MODEL_ID,
  geminiModelChain,
} from "@invisible-assistant/overlay-core/reasoning-selection";
import type { GeminiKeyVerification } from "@shared/types/credentials";
import type { GeminiSdkClient } from "./gemini-sdk-types";
import { KEY_TEST_NO_ROOM_MESSAGE, verifyModelChain } from "./verify-chain";

export const GEMINI_KEY_TEST_TIMEOUT_MS = 15_000;

/** A reply that came back but held nothing to show: not an API error, so its message is ours. */
class NoAnswerError extends Error {}

/**
 * One bounded real request, using an injected client to keep tests offline.
 * It passes only if visible answer text comes back: a stream that ends empty,
 * or only with thinking, proves the key reaches the model but not that the
 * model answers.
 */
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
    const request = async (): Promise<boolean> => {
      const stream = await client.models.generateContentStream({
        model,
        contents: [{ role: "user", parts: [{ text: "Reply with the single word: ok" }] }],
        config: {
          abortSignal: controller.signal,
          // Gemini 3 meters thinking as output and has no "off" setting —
          // `minimal` is rejected outright on 3.8 Flash, so `low` is the floor,
          // and the cap counts thinking tokens too. 256 left no room for the
          // answer when the model thought first (the test then "passed" on an
          // empty reply), so the cap is 1024: still well under a cent.
          maxOutputTokens: 1024,
          thinkingConfig: { thinkingLevel: "low" },
        },
      });
      let sawText = false;
      let cutOff = false;
      for await (const chunk of stream) {
        const candidate = chunk.candidates?.[0];
        if (candidate?.finishReason === "MAX_TOKENS") cutOff = true;
        for (const part of candidate?.content?.parts ?? []) {
          if (part.thought !== true && part.text && part.text.trim().length > 0) sawText = true;
        }
      }
      if (sawText) return true;
      throw new NoAnswerError(
        cutOff ? KEY_TEST_NO_ROOM_MESSAGE : "Gemini accepted the key but returned no answer.",
      );
    };
    await Promise.race([request(), deadline]);
    return { ok: true, model };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tests the default model and every fallback of its chain, in parallel
 * (`verify-chain.ts`). The default must answer; a fallback that does not is a
 * warning.
 */
export function verifyGeminiKeyChain(client: GeminiSdkClient): Promise<GeminiKeyVerification> {
  return verifyModelChain(geminiModelChain(DEFAULT_GEMINI_MODEL_ID), (model) =>
    verifyGeminiKey(client, model),
  );
}
