/**
 * The OpenAI provider (ADR-0030): `@tanstack/ai-openai`'s official adapter,
 * talking to OpenAI directly, behind `chat-provider.ts`'s shared `chat()`
 * translation and model chain. No intermediary such as OpenRouter: the app
 * records which model produced each answer, and a router choosing another
 * model behind it would make that record untrue.
 */

import { openaiModelChain } from "@invisible-assistant/overlay-core/reasoning-selection";
import type {
  ProviderPort,
  ProviderRequest,
} from "@invisible-assistant/overlay-core/provider-port";
import type { AnyTextAdapter } from "@tanstack/ai";
import { createOpenaiChat } from "@tanstack/ai-openai";
import { logError } from "../observability/log";
import {
  buildSearchProfileNotesTool,
  chatFailureKind,
  coalesceModels,
  firstChunkBudgetMs,
  runChat,
  type ModelFailureKind,
} from "./chat-provider";

export interface OpenaiProviderConfig {
  apiKey: string;
  profilesRoot: string;
  profileSlug: string;
  /** Same contract as `GeminiProviderConfig.withProfileNotesTool`: required, never defaulted. */
  withProfileNotesTool: boolean;
  /** Test seam: builds the adapter for a model instead of the real OpenAI one. */
  createAdapter?: (model: string) => AnyTextAdapter;
  /** Test seam: overrides the per-effort first-chunk budgets. */
  firstChunkBudgetMs?: number;
}

/**
 * Reads an OpenAI failure the way `classifyGeminiError` reads a Gemini one:
 * only a failure of *this model* is worth trying the next model for.
 */
export function classifyOpenaiError(message: string, code?: string): ModelFailureKind {
  const raw = `${code ?? ""} ${message}`;
  // An empty account is not a per-model limit: the credit belongs to the
  // account, so the fallback model would fail the same way (spec 2026-10-13, D10).
  if (/insufficient_quota|exceeded your current quota/i.test(raw)) return "other";
  if (/\b429\b|rate_limit|rate limit|quota/i.test(raw)) return "rate-limited";
  if (/\b404\b|model_not_found|does not exist|not found/i.test(raw)) return "retired";
  if (/\b50[0234]\b|server_error|overloaded|unavailable|timeout/i.test(raw)) return "overloaded";
  return "other";
}

/**
 * What a person sees. The adapter's `RUN_ERROR` carries OpenAI's raw message,
 * which is logged (ADR-0027) and never shown in a live-call UI.
 */
export function friendlyOpenaiError(
  kind: ModelFailureKind,
  message: string,
  code?: string,
): string {
  if (/invalid_api_key|incorrect api key|\b401\b/i.test(`${code ?? ""} ${message}`)) {
    return "OpenAI rejected the API key. Check it in Settings.";
  }
  if (/insufficient_quota|exceeded your current quota/i.test(`${code ?? ""} ${message}`)) {
    return "OpenAI says this account is out of credit. Check billing at platform.openai.com.";
  }
  switch (kind) {
    case "rate-limited":
      return "OpenAI has reached its request limit. Try again shortly, or check your plan and billing.";
    case "retired":
      return "This OpenAI model is not available. Update the app to use a current model.";
    default:
      return "OpenAI is unavailable right now. Try again in a moment.";
  }
}

/**
 * GPT-6 models take a reasoning effort directly, so `low` and `medium` pass
 * through unchanged; absent, OpenAI's own default applies.
 */
function modelOptionsFor(
  effort: ProviderRequest["reasoningEffort"],
): Record<string, unknown> | undefined {
  return effort ? { reasoning: { effort } } : undefined;
}

export function createOpenaiProvider(config: OpenaiProviderConfig): ProviderPort {
  const tools = config.withProfileNotesTool
    ? [buildSearchProfileNotesTool(config.profilesRoot, config.profileSlug)]
    : [];
  const createAdapter =
    config.createAdapter ??
    ((model: string): AnyTextAdapter =>
      // The adapter's model type is OpenAI's catalog; ids come from our own
      // constants and profile overrides, so the string is passed through.
      createOpenaiChat(model as Parameters<typeof createOpenaiChat>[0], config.apiKey));

  return {
    sendToProvider: (request, signal) =>
      coalesceModels({
        chain: openaiModelChain(request.model),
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
              failure = classifyOpenaiError(message, code);
              logError("openai.chatStream", new Error(message), {
                model,
                code: code ?? null,
                ...(request.traceId ? { traceId: request.traceId } : {}),
              });
              return friendlyOpenaiError(failure, message, code);
            },
          );
          return { events: events[Symbol.asyncIterator](), failure: () => failure };
        },
      }),
  };
}
