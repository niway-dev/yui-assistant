import type { GeminiKeyVerification } from "@shared/types/credentials";
import type { GeminiSdkClient } from "./gemini-sdk-types";

/**
 * One real, minimal call — the only honest answer to "does this key work?".
 * A key can be well-formed and still be revoked, unpaid, or scoped to the
 * wrong project; nothing short of Google accepting a request tells those
 * apart. The prompt is a few tokens and the reply is capped by the prompt
 * itself, so the cost is a fraction of a cent.
 *
 * Pure over an injected client, like the adapter beside it: no test here
 * ever constructs a real `GoogleGenAI`.
 */
export async function verifyGeminiKey(
  client: GeminiSdkClient,
  model: string,
): Promise<GeminiKeyVerification> {
  try {
    const stream = await client.models.generateContentStream({
      model,
      contents: [{ role: "user", parts: [{ text: "Reply with the single word: ok" }] }],
    });
    // Drain it: some failures (a bad key included) only surface once the
    // first chunk is read, not when the stream is opened.
    for await (const _chunk of stream) {
      void _chunk;
    }
    return { ok: true, model };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}
