/**
 * The Anthropic provider (ADR-0031): `@tanstack/ai-anthropic`'s official
 * adapter, talking to Anthropic directly, behind `chat-provider.ts`'s shared
 * `chat()` translation and model chain — the same shape as the OpenAI
 * provider (ADR-0030), and for the same reason no intermediary sits between.
 */

import { anthropicModelChain } from "@invisible-assistant/overlay-core/reasoning-selection";
import type {
  ProviderPort,
  ProviderRequest,
} from "@invisible-assistant/overlay-core/provider-port";
import type { AnyTextAdapter } from "@tanstack/ai";
import {
  createAnthropicChat,
  createAnthropicChatWithClient,
  type AnthropicMessagesClient,
  type AnthropicSystemPromptMetadata,
} from "@tanstack/ai-anthropic";
import { logError } from "../observability/log";
import { anthropicBilledUsage, completeAnthropicUsage } from "./anthropic-usage";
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
  const raw = `${code ?? ""} ${message}`;
  if (/\b429\b|rate_limit/i.test(raw)) return "rate-limited";
  if (/\b404\b|not_found_error/i.test(raw)) return "retired";
  if (/\b(500|502|503|504|529)\b|overloaded_error|api_error|overloaded/i.test(raw)) {
    return "overloaded";
  }
  return "other";
}

/**
 * What a person sees. The adapter's `RUN_ERROR` carries Anthropic's raw
 * message, which is logged (ADR-0027) and never shown in a live-call UI.
 */
export function friendlyAnthropicError(
  kind: ModelFailureKind,
  message: string,
  code?: string,
): string {
  const raw = `${code ?? ""} ${message}`;
  if (/authentication_error|invalid x-api-key|\b401\b/i.test(raw)) {
    return "Anthropic rejected the API key. Check it in Settings.";
  }
  // Prepaid credits are how this provider is paid for (ADR-0031), and running
  // out of them is a 400, not a 429.
  if (/credit balance/i.test(raw)) {
    return "Your Anthropic credit balance is too low. Check your plan and billing.";
  }
  switch (kind) {
    case "rate-limited":
      return "Anthropic has reached its request limit. Try again shortly, or check your plan and billing.";
    case "retired":
      return "This Anthropic model is not available. Update the app to use a current model.";
    default:
      return "Anthropic is unavailable right now. Try again in a moment.";
  }
}

/**
 * Claude's own reasoning knob is `output_config.effort`, so `low` and
 * `medium` pass through unchanged; absent, Anthropic's own default applies
 * (`high` on Sonnet 5.5, `medium` on Haiku 5.5). Thinking itself is left
 * unset, which runs adaptive thinking: Sonnet 5.5 rejects both
 * `{ type: "disabled" }` and a manual `budget_tokens` with a 400, and at
 * `low` effort the model may skip thinking for a simple question.
 */
function modelOptionsFor(
  effort: ProviderRequest["reasoningEffort"],
): Record<string, unknown> | undefined {
  return effort ? { output_config: { effort } } : undefined;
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
 * The real adapter for one model, with its Messages client wrapped so the
 * usage it reports is complete (`anthropic-usage.ts`, ADR-0041). The adapter
 * keeps its client private; this reads it back out of an adapter built with
 * the real constructor, and a test pins that the field is still there after an
 * upgrade. If it is not, the adapter is returned as built and usage falls back
 * to whatever `message_delta` carries.
 *
 * The adapter's model type is its own catalog, which does not list every
 * current model (Claude Haiku 5.5 is missing from 0.19.4); ids come from our
 * own constants and profile overrides, so the string is passed through.
 */
export function createAnthropicAdapter(
  model: string,
  apiKey: string,
  clientOptions?: Parameters<typeof createAnthropicChat>[2],
): AnyTextAdapter {
  type Model = Parameters<typeof createAnthropicChat>[0];
  const adapter = createAnthropicChat(model as Model, apiKey, clientOptions);
  const client = (adapter as unknown as { client?: AnthropicMessagesClient }).client;
  if (typeof client?.beta?.messages?.create !== "function") return adapter;
  return createAnthropicChatWithClient(model as Model, completeAnthropicUsage(client));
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
            modelOptionsFor(request.reasoningEffort),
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
            anthropicBilledUsage,
          );
          return { events: events[Symbol.asyncIterator](), failure: () => failure };
        },
      }),
  };
}
