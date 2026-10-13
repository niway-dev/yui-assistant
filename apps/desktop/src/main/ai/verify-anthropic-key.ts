import {
  anthropicModelChain,
  DEFAULT_ANTHROPIC_MODEL_ID,
} from "@invisible-assistant/overlay-core/reasoning-selection";
import type { GeminiKeyVerification } from "@shared/types/credentials";
import type { AnyTextAdapter } from "@tanstack/ai";
import { runChat } from "./chat-provider";
import { KEY_TEST_NO_ROOM_MESSAGE, verifyModelChain } from "./verify-chain";

export const ANTHROPIC_KEY_TEST_TIMEOUT_MS = 15_000;

/**
 * The output ceiling of the test call. Thinking counts toward `max_tokens`, so
 * the old ceiling of 32 was spent before the model said anything and the test
 * passed on an empty reply. 1024 leaves room for adaptive thinking at `low`
 * effort and an answer, and still costs a fraction of a cent.
 */
export const ANTHROPIC_KEY_TEST_MAX_TOKENS = 1024;

/**
 * One bounded real request on `model`, with no fallback: the point is to
 * prove this key reaches this model and that it answers with visible text. On failure the message is Anthropic's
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
    let endedEmpty = false;
    let cutOff = false;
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
      { max_tokens: ANTHROPIC_KEY_TEST_MAX_TOKENS, output_config: { effort: "low" } },
      // `runChat` keeps a cut-off after some text as a `length` answer, and
      // turns one with no text into an `empty` error, saying it was a length
      // stop (ADR-0034 D3).
      (_message, code, endedBy) => {
        endedEmpty = code === "empty";
        cutOff = endedBy === "length";
        return undefined;
      },
    );
    for await (const event of events) {
      if (event.type === "text-delta" && event.text.trim().length > 0) sawText = true;
      if (event.type === "error") {
        // A cut-off with no text is a failure that says why (spec D11), not
        // the generic empty-answer sentence a live answer shows.
        if (cutOff) return { ok: false, message: KEY_TEST_NO_ROOM_MESSAGE };
        if (endedEmpty) {
          return { ok: false, message: "Anthropic accepted the key but returned no answer." };
        }
        return { ok: false, message: event.message };
      }
      if (event.type === "done") {
        return sawText
          ? { ok: true, model }
          : { ok: false, message: "Anthropic accepted the key but returned no answer." };
      }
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

/**
 * Tests the default model and every fallback of its chain, in parallel
 * (`verify-chain.ts`). `createAdapter` builds the adapter for one model.
 */
export function verifyAnthropicKeyChain(
  createAdapter: (model: string) => AnyTextAdapter,
): Promise<GeminiKeyVerification> {
  return verifyModelChain(anthropicModelChain(DEFAULT_ANTHROPIC_MODEL_ID), (model) =>
    verifyAnthropicKey(createAdapter(model), model),
  );
}
