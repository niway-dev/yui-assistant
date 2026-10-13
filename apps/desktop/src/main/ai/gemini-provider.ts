/**
 * The concrete Gemini provider — implements the pure `ProviderPort`
 * (`@invisible-assistant/overlay-core/provider-port`) with our own
 * `GeminiTextAdapter` behind `chat-provider.ts`'s shared `chat()` translation
 * and model chain. Everywhere else in the app only ever sees the port's
 * provider-agnostic event union, never an AG-UI shape.
 */

import { geminiModelChain } from "@invisible-assistant/overlay-core/reasoning-selection";
import type { ProviderPort } from "@invisible-assistant/overlay-core/provider-port";
import {
  buildSearchProfileNotesTool,
  chatFailureKind,
  coalesceModels,
  firstChunkBudgetMs,
  runChat,
  type ModelFailureKind,
} from "./chat-provider";
import { GeminiTextAdapter } from "./gemini-text-adapter";
import type { GeminiSdkClient } from "./gemini-sdk-types";

export { firstChunkBudgetMs, toProviderUsage } from "./chat-provider";

export interface GeminiProviderConfig {
  client: GeminiSdkClient;
  /** Scopes the one safe tool to this profile's own notes — never a general filesystem tool. */
  profilesRoot: string;
  profileSlug: string;
  /**
   * Whether `searchProfileNotes` is offered to the model at all. Required,
   * not defaulted: a general Ask promises no profile material leaves the
   * machine, and a tool the model may call is a door that promise has to
   * close explicitly. A caller that forgets should fail to compile, not
   * silently register the tool.
   */
  withProfileNotesTool: boolean;
  /** Test seam: overrides {@link firstChunkBudgetMs}'s per-effort budgets. */
  firstChunkBudgetMs?: number;
}

/**
 * Constructs a real, network-capable `ProviderPort` for one profile. Never
 * call this directly from outside `reasoning-provider.ts`'s own
 * `buildGeminiPort` — that is the one function
 * `@invisible-assistant/overlay-core/reasoning-session`'s confidential gate
 * is wired to invoke, and only when it has genuinely allowed the call.
 */
export function createGeminiProvider(config: GeminiProviderConfig): ProviderPort {
  const tools = config.withProfileNotesTool
    ? [buildSearchProfileNotesTool(config.profilesRoot, config.profileSlug)]
    : [];

  return {
    sendToProvider: (request, signal) =>
      coalesceModels({
        chain: geminiModelChain(request.model),
        requestedModel: request.model,
        ...(request.traceId ? { traceId: request.traceId } : {}),
        budgetMs: firstChunkBudgetMs(request.reasoningEffort, config.firstChunkBudgetMs),
        signal,
        attempt: (model, attemptSignal) => {
          const adapter = new GeminiTextAdapter(
            {
              client: config.client,
              reasoningEffort: request.reasoningEffort,
              ...(request.traceId ? { traceId: request.traceId } : {}),
            },
            model,
          );
          // `GeminiTextAdapter` already turns a failure into a friendly
          // sentence and logs the raw one, so `RUN_ERROR` passes through;
          // only an empty answer is decided later, by `runChat`.
          let decided: ModelFailureKind | null = null;
          const events = runChat(adapter, request, tools, attemptSignal, undefined, (_, code) => {
            decided = chatFailureKind(code) ?? decided;
            return undefined;
          });
          return {
            events: events[Symbol.asyncIterator](),
            failure: () => decided ?? adapter.lastFailure,
          };
        },
      }),
  };
}
