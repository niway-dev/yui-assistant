/**
 * The Anthropic provider (ADR-0031): `@tanstack/ai-anthropic`'s official
 * adapter, talking to Anthropic directly, behind `chat-provider.ts`'s shared
 * `chat()` translation and model chain — the same shape as the OpenAI
 * provider (ADR-0030), and for the same reason no intermediary sits between.
 */

import { anthropicModelChain } from "@invisible-assistant/overlay-core/reasoning-selection";
import type { ProviderPort } from "@invisible-assistant/overlay-core/provider-port";
import type { AnyTextAdapter } from "@tanstack/ai";
import { createAnthropicChat, type AnthropicSystemPromptMetadata } from "@tanstack/ai-anthropic";
import { logError } from "../observability/log";
import {
  buildSearchProfileNotesTool,
  chatFailureKind,
  coalesceModels,
  firstChunkBudgetMs,
  runChat,
  type ModelFailureKind,
} from "./chat-provider";

export interface AnthropicProviderConfig {
  apiKey: string;
  profilesRoot: string;
  profileSlug: string;
  /** Same contract as `GeminiProviderConfig.withProfileNotesTool`: required, never defaulted. */
  withProfileNotesTool: boolean;
  /** Test seam: builds the adapter for a model instead of the real Anthropic one. */
  createAdapter?: (model: string) => AnyTextAdapter;
  /** Test seam: overrides the per-effort first-chunk budgets. */
  firstChunkBudgetMs?: number;
}

/**
 * Reads an Anthropic failure the way `classifyGeminiError` reads a Gemini
 * one: only a failure of *this model* is worth trying the next model for.
 * The adapter's `code` is the HTTP status, and the message carries the error
 * body, whose `type` names the cause (`overloaded_error` is Anthropic's 529).
 */
export function classifyAnthropicError(message: string, code?: string): ModelFailureKind {
  // Structured fields only (spec D9): the HTTP status (the adapter's `code`,
  // or the one the SDK puts at the start of its message), then the error
  // body's own `type` — never a number or a word somewhere in the prose.
  if (code === "incomplete-stream") return "overloaded";
  const status = code ?? /^(\d{3})\b/.exec(message.trim())?.[1];
  const type = /"error"\s*:\s*\{\s*"type"\s*:\s*"([a-z_]+)"/.exec(message)?.[1];
  if (status === "400" || type === "invalid_request_error") return "other";
  if (status === "429" || type === "rate_limit_error") return "rate-limited";
  if (status === "404" || type === "not_found_error") return "retired";
  if (
    (status !== undefined && ["500", "502", "503", "504", "529"].includes(status)) ||
    type === "overloaded_error" ||
    type === "api_error"
  ) {
    return "overloaded";
  }
  return "other";
}

/**
 * What a person sees. The adapter's `RUN_ERROR` carries Anthropic's raw
 * message, which is logged (ADR-0027) and never shown in a live-call UI.
 */
const ANTHROPIC_BAD_KEY = "Anthropic rejected the API key. Check it in Settings.";
const ANTHROPIC_NO_CREDIT =
  "Your Anthropic credit balance is too low. Check your plan and billing.";
const ANTHROPIC_RATE_LIMITED_MESSAGE =
  "Anthropic has reached its request limit. Try again shortly, or check your plan and billing.";
const ANTHROPIC_RETIRED_MESSAGE =
  "This Anthropic model is not available. Update the app to use a current model.";
const ANTHROPIC_UNAVAILABLE = "Anthropic is unavailable right now. Try again in a moment.";

/** Every sentence an Anthropic failure can be shown as (spec I6's closed set). */
export const ANTHROPIC_FRIENDLY_MESSAGES: readonly string[] = [
  ANTHROPIC_BAD_KEY,
  ANTHROPIC_NO_CREDIT,
  ANTHROPIC_RATE_LIMITED_MESSAGE,
  ANTHROPIC_RETIRED_MESSAGE,
  ANTHROPIC_UNAVAILABLE,
];

export function friendlyAnthropicError(
  kind: ModelFailureKind,
  message: string,
  code?: string,
): string {
  const raw = `${code ?? ""} ${message}`;
  if (/authentication_error|invalid x-api-key|\b401\b/i.test(raw)) {
    return ANTHROPIC_BAD_KEY;
  }
  // Prepaid credits are how this provider is paid for (ADR-0031), and running
  // out of them is a 400, not a 429.
  if (/credit balance/i.test(raw)) {
    return ANTHROPIC_NO_CREDIT;
  }
  switch (kind) {
    case "rate-limited":
      return ANTHROPIC_RATE_LIMITED_MESSAGE;
    case "retired":
      return ANTHROPIC_RETIRED_MESSAGE;
    default:
      return ANTHROPIC_UNAVAILABLE;
  }
}

/**
 * The stable prefix (ADR-0007) is marked as a prompt-cache breakpoint, so a
 * second Ask in the same profile reads it from Anthropic's cache instead of
 * paying for it again. Unverified against the live API until ADR-0007's
 * measurement is repeated for this provider.
 */
const CACHED_SYSTEM_PROMPT: AnthropicSystemPromptMetadata = {
  cache_control: { type: "ephemeral" },
};

/**
 * The real adapter for one model. Since 1.0 its usage is complete and billed
 * (ADR-0041): it fills the counts a short `message_delta` leaves out from
 * `message_start`, and `promptTokens` already includes cache reads and writes.
 *
 * The adapter's model type is its own catalog; ids come from our own constants
 * and profile overrides, so the string is passed through.
 */
export function createAnthropicAdapter(
  model: string,
  apiKey: string,
  clientOptions?: Parameters<typeof createAnthropicChat>[2],
): AnyTextAdapter {
  type Model = Parameters<typeof createAnthropicChat>[0];
  return createAnthropicChat(model as Model, apiKey, clientOptions);
}

export function createAnthropicProvider(config: AnthropicProviderConfig): ProviderPort {
  const tools = config.withProfileNotesTool
    ? [buildSearchProfileNotesTool(config.profilesRoot, config.profileSlug)]
    : [];
  const createAdapter =
    config.createAdapter ??
    ((model: string): AnyTextAdapter => createAnthropicAdapter(model, config.apiKey));

  return {
    sendToProvider: (request, signal) =>
      coalesceModels({
        chain: anthropicModelChain(request.model),
        requestedModel: request.model,
        ...(request.traceId ? { traceId: request.traceId } : {}),
        budgetMs: firstChunkBudgetMs(request.reasoningEffort, config.firstChunkBudgetMs),
        signal,
        attempt: (model, attemptSignal) => {
          let failure: ModelFailureKind | null = null;
          const events = runChat(
            createAdapter(model),
            request,
            tools,
            attemptSignal,
            // Effort travels as `chat({ reasoning })` (`runChat`), which 1.0 sends
            // as `output_config.effort`; absent, Anthropic's own default applies
            // (`high` on Sonnet 5.5, `medium` on Haiku 5.5). Thinking stays
            // adaptive: Sonnet 5.5 rejects `{ type: "disabled" }` and a manual
            // `budget_tokens` with a 400, and at `low` effort the model may skip
            // thinking for a simple question.
            undefined,
            (message, code) => {
              // `empty`/`blocked` come from `runChat` with a product sentence
              // already; only a provider's own failure is raw (ADR-0027).
              const decided = chatFailureKind(code);
              if (decided) {
                failure = decided;
                return undefined;
              }
              failure = classifyAnthropicError(message, code);
              logError("anthropic.chatStream", new Error(message), {
                model,
                code: code ?? null,
                ...(request.traceId ? { traceId: request.traceId } : {}),
              });
              return friendlyAnthropicError(failure, message, code);
            },
            { ...CACHED_SYSTEM_PROMPT },
          );
          return { events: events[Symbol.asyncIterator](), failure: () => failure };
        },
      }),
  };
}
