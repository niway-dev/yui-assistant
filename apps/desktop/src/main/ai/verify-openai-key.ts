import type { GeminiKeyVerification } from "@shared/types/credentials";
import type { AnyTextAdapter } from "@tanstack/ai";
import { runChat } from "./chat-provider";

export const OPENAI_KEY_TEST_TIMEOUT_MS = 15_000;

/**
 * One bounded real request on `model`, with no fallback: the point is to
 * prove this key reaches this model. On failure the message is OpenAI's own,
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
      if (event.type === "error") return { ok: false, message: event.message };
      if (event.type === "done") return { ok: true, model };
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
