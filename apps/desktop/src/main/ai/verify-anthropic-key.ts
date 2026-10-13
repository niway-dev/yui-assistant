import type { GeminiKeyVerification } from "@shared/types/credentials";
import type { AnyTextAdapter } from "@tanstack/ai";
import { runChat } from "./chat-provider";

export const ANTHROPIC_KEY_TEST_TIMEOUT_MS = 15_000;

/**
 * The output ceiling of the test call, kept tiny so the test costs a fraction
 * of a cent. A reply cut off at this ceiling still proves the point: the key
 * was accepted and the model answered.
 */
export const ANTHROPIC_KEY_TEST_MAX_TOKENS = 32;

/**
 * One bounded real request on `model`, with no fallback: the point is to
 * prove this key reaches this model. On failure the message is Anthropic's
 * own, shown verbatim beside the key the person just pasted, as the Gemini
 * and OpenAI tests do with theirs.
 */
export async function verifyAnthropicKey(
  adapter: AnyTextAdapter,
  model: string,
): Promise<GeminiKeyVerification> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<GeminiKeyVerification>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ ok: false, message: "Anthropic key test timed out. Please try again." });
    }, ANTHROPIC_KEY_TEST_TIMEOUT_MS);
  });
  const request = async (): Promise<GeminiKeyVerification> => {
    let cutOff = false;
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
      { max_tokens: ANTHROPIC_KEY_TEST_MAX_TOKENS, output_config: { effort: "low" } },
      (_message, code) => {
        cutOff = code === "max_tokens";
        return undefined;
      },
    );
    for await (const event of events) {
      if (event.type === "error") {
        return cutOff ? { ok: true, model } : { ok: false, message: event.message };
      }
      if (event.type === "done") return { ok: true, model };
    }
    return { ok: false, message: "Anthropic ended the test without an answer." };
  };
  try {
    return await Promise.race([request(), deadline]);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}
