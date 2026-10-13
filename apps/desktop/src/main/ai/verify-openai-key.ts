import {
  DEFAULT_OPENAI_MODEL_ID,
  openaiModelChain,
} from "@invisible-assistant/overlay-core/reasoning-selection";
import type { GeminiKeyVerification } from "@shared/types/credentials";
import type { AnyTextAdapter } from "@tanstack/ai";
import { runChat } from "./chat-provider";
import { verifyModelChain } from "./verify-chain";

export const OPENAI_KEY_TEST_TIMEOUT_MS = 15_000;

/**
 * One bounded real request on `model`, with no fallback: the point is to
 * prove this key reaches this model and that it answers with visible text. On failure the message is OpenAI's own,
 * shown verbatim beside the key the person just pasted, as the Gemini test
 * does with Google's.
 */
export async function verifyOpenaiKey(
  adapter: AnyTextAdapter,
  model: string,
): Promise<GeminiKeyVerification> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<GeminiKeyVerification>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ ok: false, message: "OpenAI key test timed out. Please try again." });
    }, OPENAI_KEY_TEST_TIMEOUT_MS);
  });
  const request = async (): Promise<GeminiKeyVerification> => {
    let sawText = false;
    const events = runChat(
      adapter,
      {
        model,
        systemPrompt: "Reply with the single word: ok",
        messages: [{ role: "user", content: "ok?" }],
        reasoningEffort: "low",
      },
      [],
      controller.signal,
      { reasoning: { effort: "low" } },
    );
    for await (const event of events) {
      if (event.type === "text-delta" && event.text.trim().length > 0) sawText = true;
      if (event.type === "error") return { ok: false, message: event.message };
      if (event.type === "done") {
        return sawText
          ? { ok: true, model }
          : { ok: false, message: "OpenAI accepted the key but returned no answer." };
      }
    }
    return { ok: false, message: "OpenAI ended the test without an answer." };
  };
  try {
    return await Promise.race([request(), deadline]);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tests the default model and every fallback of its chain, in parallel
 * (`verify-chain.ts`). `createAdapter` builds the adapter for one model.
 */
export function verifyOpenaiKeyChain(
  createAdapter: (model: string) => AnyTextAdapter,
): Promise<GeminiKeyVerification> {
  return verifyModelChain(openaiModelChain(DEFAULT_OPENAI_MODEL_ID), (model) =>
    verifyOpenaiKey(createAdapter(model), model),
  );
}
