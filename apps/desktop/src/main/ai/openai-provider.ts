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

/** OpenAI error codes and HTTP statuses, read exactly — never a word in the prose (spec D9). */
const OPENAI_RATE_LIMITED = new Set(["429", "rate_limit_exceeded"]);
/**
 * An empty account is not a per-model limit: the credit belongs to the
 * account, so the fallback model would fail the same way (thinking-models
 * spec 2026-10-13, D10). OpenAI says so in its error code, which the SDK's
 * `APIError.code` carries and `@tanstack/ai` prefers over the HTTP status.
 */
const OPENAI_NO_CREDIT_CODE = "insufficient_quota";
const OPENAI_RETIRED = new Set(["404", "model_not_found"]);
const OPENAI_OVERLOADED = new Set(["500", "502", "503", "504", "server_error"]);

/**
 * Reads an OpenAI failure the way `classifyGeminiError` reads a Gemini one:
 * only a failure of *this model* is worth trying the next model for. It reads
 * structured fields only — the adapter's `code` (OpenAI's error code, or the
 * HTTP status), then the status the SDK puts at the start of its message —
 * so a `400` whose text happens to mention "quota" or "500" is never read as
 * a model failure. A `400`/`invalid_request_error` is always `other`.
 */
export function classifyOpenaiError(message: string, code?: string): ModelFailureKind {
  const status = /^(\d{3})\b/.exec(message.trim())?.[1];
  const keys = [code, status].filter((key): key is string => key !== undefined);
  if (keys.some((key) => key === "400" || key === "invalid_request_error")) return "other";
  if (keys.includes(OPENAI_NO_CREDIT_CODE)) return "other";
  if (keys.some((key) => OPENAI_RATE_LIMITED.has(key))) return "rate-limited";
  if (keys.some((key) => OPENAI_RETIRED.has(key))) return "retired";
  if (keys.some((key) => OPENAI_OVERLOADED.has(key))) return "overloaded";
  return "other";
}

/**
 * What a person sees. The adapter's `RUN_ERROR` carries OpenAI's raw message,
 * which is logged (ADR-0027) and never shown in a live-call UI.
 */
const OPENAI_BAD_KEY = "OpenAI rejected the API key. Check it in Settings.";
const OPENAI_NO_CREDIT =
  "OpenAI says this account is out of credit. Check billing at platform.openai.com.";
const OPENAI_RATE_LIMITED_MESSAGE =
  "OpenAI has reached its request limit. Try again shortly, or check your plan and billing.";
const OPENAI_RETIRED_MESSAGE =
  "This OpenAI model is not available. Update the app to use a current model.";
const OPENAI_UNAVAILABLE = "OpenAI is unavailable right now. Try again in a moment.";

/** Every sentence an OpenAI failure can be shown as (spec I6's closed set). */
export const OPENAI_FRIENDLY_MESSAGES: readonly string[] = [
  OPENAI_BAD_KEY,
  OPENAI_NO_CREDIT,
  OPENAI_RATE_LIMITED_MESSAGE,
  OPENAI_RETIRED_MESSAGE,
  OPENAI_UNAVAILABLE,
];

export function friendlyOpenaiError(
  kind: ModelFailureKind,
  message: string,
  code?: string,
): string {
  if (code === "invalid_api_key" || code === "401" || /^401\b/.test(message.trim())) {
    return OPENAI_BAD_KEY;
  }
  if (code === OPENAI_NO_CREDIT_CODE) return OPENAI_NO_CREDIT;
  switch (kind) {
    case "rate-limited":
      return OPENAI_RATE_LIMITED_MESSAGE;
    case "retired":
      return OPENAI_RETIRED_MESSAGE;
    default:
      return OPENAI_UNAVAILABLE;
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
