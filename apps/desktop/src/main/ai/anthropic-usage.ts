/**
 * Anthropic's usage, made complete and billed-total (ADR-0041, D7).
 *
 * Two gaps sit between the API and `ProviderUsage`:
 *
 * 1. `@tanstack/ai-anthropic` 0.19.4 reads usage only from the final
 *    `message_delta` event. Anthropic documents that event's counts as
 *    cumulative, but its own streaming examples show `message_delta.usage`
 *    carrying just `output_tokens` in some responses, with the input and cache
 *    counts only on `message_start`. The adapter turns a missing
 *    `input_tokens` into `0` and never sees the cache counts, so ADR-0007's
 *    "did the cache hit?" check would read "no" for a hit. The adapter cannot
 *    be upgraded under `@tanstack/ai` 0.64.1 (ADR-0031 decision 3), so
 *    {@link completeAnthropicUsage} wraps the Messages client the adapter
 *    calls and fills the missing counts into the final `message_delta`.
 * 2. Anthropic's `input_tokens` is only what follows the last cache
 *    breakpoint. Cache reads and writes are separate counters, so the adapter's
 *    prompt count understates the input. {@link anthropicBilledUsage} adds them
 *    back so `inputTokens` means the same thing it does for the other providers.
 *
 * Whether Sonnet 5.5 sends the short or the full `message_delta` has not been
 * observed (no live call yet); the wrapper handles both.
 */

import type { AnthropicMessagesClient } from "@tanstack/ai-anthropic";
import type { ProviderUsage } from "@invisible-assistant/overlay-core/provider-port";
import { toProviderUsage } from "./chat-provider";

const INPUT_FIELDS = [
  "input_tokens",
  "cache_creation_input_tokens",
  "cache_read_input_tokens",
] as const;

type RawEvent = { type?: unknown; message?: { usage?: unknown }; usage?: unknown };
type RawUsage = Record<string, unknown>;

function isRecord(value: unknown): value is RawUsage {
  return typeof value === "object" && value !== null;
}

async function* withCompleteUsage(stream: AsyncIterable<unknown>): AsyncGenerator<unknown> {
  let startUsage: RawUsage | undefined;
  for await (const event of stream) {
    const raw = event as RawEvent;
    if (raw.type === "message_start" && isRecord(raw.message?.usage)) {
      startUsage = raw.message.usage;
    }
    if (raw.type === "message_delta" && startUsage !== undefined) {
      const deltaUsage = isRecord(raw.usage) ? raw.usage : {};
      const filled: RawUsage = { ...deltaUsage };
      // Only a field the delta lacks is taken from the start: the delta's own
      // counts are cumulative and win, so nothing is counted twice.
      for (const field of INPUT_FIELDS) {
        if (filled[field] === undefined || filled[field] === null) {
          if (startUsage[field] !== undefined) filled[field] = startUsage[field];
        }
      }
      yield { ...(event as object), usage: filled };
      continue;
    }
    yield event;
  }
}

/** The same client, whose streamed responses carry complete usage on `message_delta`. */
export function completeAnthropicUsage(client: AnthropicMessagesClient): AnthropicMessagesClient {
  const original = client.beta.messages.create as (...args: unknown[]) => unknown;
  return {
    beta: {
      messages: {
        create: (async (...args: unknown[]) => {
          const result = await original.apply(client.beta.messages, args);
          return isAsyncIterable(result) ? withCompleteUsage(result) : result;
        }) as unknown as AnthropicMessagesClient["beta"]["messages"]["create"],
      },
    },
  };
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return typeof value === "object" && value !== null && Symbol.asyncIterator in value;
}

/**
 * Billed totals from the adapter's usage, which counts only the uncached part
 * of the input: cache reads and writes are added to `inputTokens`, and
 * `totalTokens` is recomputed from it.
 */
export function anthropicBilledUsage(usage: unknown): ProviderUsage | undefined {
  const base = toProviderUsage(usage);
  if (!base) return undefined;
  const inputTokens = base.inputTokens + (base.cachedTokens ?? 0) + (base.cacheWriteTokens ?? 0);
  return { ...base, inputTokens, totalTokens: inputTokens + base.outputTokens };
}
