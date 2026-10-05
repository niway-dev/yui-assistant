/**
 * The concrete Gemini adapter — implements the pure `ProviderPort`
 * (`@invisible-assistant/overlay-core/provider-port`) by wiring
 * `@tanstack/ai`'s real `chat()` engine to our real `GeminiTextAdapter` plus
 * the one safe, read-only tool (`09-reimplementation-reference.md` §6),
 * defined once with Zod per that section's own instruction. This is the one
 * module that translates `chat()`'s AG-UI event stream into this product's
 * own small, provider-agnostic `ProviderStreamEvent` union — everywhere else
 * in the app (the confidential gate, the ask-session orchestration, its
 * tests) only ever sees that union, never an AG-UI shape. That containment
 * is what "the provider change without touching the memory logic" means in
 * practice (see `provider-port.ts`'s own doc comment).
 */

import { searchProfileNotes } from "@invisible-assistant/overlay-core/profile-notes-tool";
import { geminiModelChain } from "@invisible-assistant/overlay-core/reasoning-selection";
import type {
  ProviderMessage,
  ProviderPort,
  ProviderRequest,
  ProviderStreamEvent,
  ProviderUsage,
} from "@invisible-assistant/overlay-core/provider-port";
import { chat, fromSpecTokenUsage, toolDefinition } from "@tanstack/ai";
import type { ModelMessage } from "@tanstack/ai";
import { z } from "zod";
import { log } from "../observability/log";
import { GeminiTextAdapter } from "./gemini-text-adapter";
import type { GeminiSdkClient } from "./gemini-sdk-types";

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
 * How long one model in the chain may stay silent before the next is tried.
 * A live answer thinks at `low`, so its first word normally lands within a
 * couple of seconds; an explanation (`medium`) or a recap/digest (provider
 * default) thinks longer before writing anything.
 */
export function firstChunkBudgetMs(
  effort: ProviderRequest["reasoningEffort"],
  override?: number,
): number {
  if (override !== undefined) return override;
  return effort === "low" ? 6_000 : 20_000;
}

/**
 * The iterator's first result, or `"timeout"` if it takes longer than
 * `budgetMs`. The pending `next()` is left to settle on its own after a
 * timeout, with its rejection swallowed, since the attempt is abandoned.
 */
async function withinBudget<T>(
  iterator: AsyncIterator<T>,
  budgetMs: number,
): Promise<IteratorResult<T> | "timeout"> {
  const pending = iterator.next();
  pending.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), budgetMs);
  });
  try {
    return await Promise.race([pending, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function buildSearchProfileNotesTool(profilesRoot: string, profileSlug: string) {
  const definition = toolDefinition({
    name: "searchProfileNotes",
    description:
      "Search this profile's own notes (its context/*.md files) for lines matching a query. " +
      "Use this to re-find a specific detail already provided in the profile's notes when the " +
      "instructions/notes already given do not seem to contain it verbatim.",
    inputSchema: z.object({
      query: z.string().describe("A word or short phrase to search for, case-insensitive."),
    }),
    outputSchema: z.object({
      query: z.string(),
      matches: z.array(z.object({ filename: z.string(), snippet: z.string() })),
    }),
  });

  // No approval (09 §6's own table: "part of the chosen session context") —
  // registering it as a server tool with a real `execute` is what makes
  // `chat()`'s agent loop run it automatically, with no human-in-the-loop
  // gate anywhere in this path.
  return definition.server(({ query }) => searchProfileNotes(profilesRoot, profileSlug, query));
}

/** A plain, "tanstack-shaped" token usage object — `TokenUsage`, identified by carrying `promptTokens` (as opposed to the AG-UI spec's `SpecTokenUsage[]` array form). */
interface TanstackTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  promptTokensDetails?: { cachedTokens?: number };
}

function isTanstackTokenUsage(value: unknown): value is TanstackTokenUsage {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value) && "promptTokens" in value
  );
}

/**
 * Converts whatever shape `chat()`'s `RUN_FINISHED` event carries `usage`
 * as — `@tanstack/ai`'s own `TokenUsage` (this SDK's direct-consumption
 * shape, per `gemini-text-adapter.test.ts`'s own empirical check) or the
 * AG-UI spec's `SpecTokenUsage[]` array form, which the public type also
 * allows — into this product's own `ProviderUsage`. `undefined` when the
 * provider reported nothing at all: never a zero-filled object (see
 * `provider-port.ts`'s `ProviderUsage` doc comment).
 *
 * Exported (only) so `gemini-provider.test.ts` can exercise the
 * `SpecTokenUsage[]` branch directly: this module's own empirical
 * investigation (`gemini-text-adapter.test.ts`) found that `chat()`'s
 * direct-consumption path never actually produces that shape — Gemini
 * always arrives here as the plain `TokenUsage` object — but the public
 * `@ag-ui/core` `RunFinishedEvent.usage` type declares both as valid, so the
 * branch stays reachable by type even though not in observed practice.
 */
export function toProviderUsage(usage: unknown): ProviderUsage | undefined {
  if (usage === undefined) return undefined;
  const tanstackUsage = isTanstackTokenUsage(usage)
    ? usage
    : fromSpecTokenUsage(Array.isArray(usage) ? usage : undefined);
  if (!tanstackUsage) return undefined;
  return {
    inputTokens: tanstackUsage.promptTokens,
    outputTokens: tanstackUsage.completionTokens,
    totalTokens: tanstackUsage.totalTokens,
    ...(tanstackUsage.promptTokensDetails?.cachedTokens !== undefined
      ? { cachedTokens: tanstackUsage.promptTokensDetails.cachedTokens }
      : {}),
  };
}

function toModelMessage(message: ProviderMessage): ModelMessage {
  if (typeof message.content === "string") {
    return { role: message.role, content: message.content };
  }
  return {
    role: message.role,
    content: message.content.map((part) =>
      part.type === "text"
        ? { type: "text" as const, content: part.text }
        : {
            type: "image" as const,
            source: { type: "data" as const, value: part.base64Data, mimeType: part.mimeType },
          },
    ),
  };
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

  /**
   * One attempt on the adapter's model. The caller keeps the adapter so it can
   * read `lastFailure` when the attempt ends in an error.
   */
  async function* runOnModel(
    request: ProviderRequest,
    adapter: GeminiTextAdapter,
    signal?: AbortSignal,
  ): AsyncGenerator<ProviderStreamEvent> {
    const stream = chat({
      adapter,
      systemPrompts: [request.systemPrompt],
      messages: request.messages.map(toModelMessage),
      tools,
      ...(signal ? { abortController: abortControllerFromSignal(signal) } : {}),
    });

    let accumulatedText = "";
    let lastFinishReason: "stop" | "length" = "stop";
    let usage: ProviderUsage | undefined;
    // The public/normalized TOOL_CALL_END event (unlike our own adapter's
    // internal yield) does not carry the tool's name — only TOOL_CALL_START
    // does (@tanstack/ai's own AG-UI type narrowing, confirmed empirically
    // by this module's own test). Tracked here, keyed by toolCallId.
    const toolNamesByCallId = new Map<string, string>();

    // A tool-calling run emits one RUN_STARTED/RUN_FINISHED pair PER TURN
    // (one before the tool call, one after chat()'s agent loop re-invokes
    // the adapter with the tool's result appended) — the stream only
    // genuinely ends once the whole run is done, not on the first
    // RUN_FINISHED. `done` is therefore yielded once, after the loop
    // drains naturally, using whatever text/finishReason accumulated
    // across every turn. RUN_ERROR is different: it is a true terminal for
    // the whole run, so it returns immediately.
    for await (const event of stream) {
      if (
        event.type === "TEXT_MESSAGE_CONTENT" &&
        "delta" in event &&
        typeof event.delta === "string"
      ) {
        accumulatedText += event.delta;
        yield { type: "text-delta", text: event.delta };
      } else if (event.type === "TOOL_CALL_START" && "toolCallId" in event) {
        const toolName = "toolCallName" in event ? String(event.toolCallName ?? "") : "";
        toolNamesByCallId.set(event.toolCallId, toolName);
      } else if (event.type === "TOOL_CALL_END" && "toolCallId" in event) {
        yield {
          type: "tool-call",
          toolCallId: event.toolCallId,
          toolName: toolNamesByCallId.get(event.toolCallId) ?? "",
          input: "input" in event ? event.input : undefined,
        };
      } else if (event.type === "TOOL_CALL_RESULT" && "toolCallId" in event) {
        yield {
          type: "tool-result",
          toolCallId: event.toolCallId,
          // Looked up by call id like `tool-call` above, not read off a
          // single tool constant: there may be no tool registered at all.
          toolName: toolNamesByCallId.get(event.toolCallId) ?? "",
          output: "content" in event ? event.content : undefined,
        };
      } else if (event.type === "RUN_FINISHED") {
        if ("finishReason" in event && event.finishReason === "length") lastFinishReason = "length";
        // A tool-calling run emits one RUN_FINISHED per turn. Assigned
        // unconditionally on every one seen, including when this turn's
        // own mapping is `undefined` — "last wins" means the LAST turn's
        // answer is what `done` reports, not an earlier turn's usage
        // surviving because a later turn happened to report none.
        usage = "usage" in event ? toProviderUsage(event.usage) : undefined;
      } else if (event.type === "RUN_ERROR") {
        const message = "message" in event ? String(event.message) : "Unknown provider error.";
        yield { type: "error", message };
        return;
      }
    }

    yield {
      type: "done",
      text: accumulatedText,
      finishReason: lastFinishReason,
      ...(usage !== undefined ? { usage } : {}),
    };
  }

  return {
    /**
     * Coalesces over `geminiModelChain(request.model)`: the first model that
     * answers wins. It moves to the next model when one fails for a reason
     * of its own (retired, overloaded, rate-limited) or stays silent past its
     * first-chunk budget, and only while nothing has been yielded — once text
     * or a tool call has reached the caller, a second model would repeat or
     * contradict it, so the error stands.
     */
    async *sendToProvider(
      request: ProviderRequest,
      signal?: AbortSignal,
    ): AsyncIterable<ProviderStreamEvent> {
      const chain = geminiModelChain(request.model);
      const budgetMs = firstChunkBudgetMs(request.reasoningEffort, config.firstChunkBudgetMs);
      for (const [index, model] of chain.entries()) {
        const adapter = new GeminiTextAdapter(
          { client: config.client, reasoningEffort: request.reasoningEffort },
          model,
        );
        const next = chain[index + 1];
        // Each attempt gets its own controller, so a model that is given up on
        // can be aborted without aborting the caller's run.
        const attempt = new AbortController();
        const onCallerAbort = (): void => attempt.abort();
        if (signal?.aborted) attempt.abort();
        else signal?.addEventListener("abort", onCallerAbort, { once: true });
        const iterator = runOnModel(request, adapter, attempt.signal)[Symbol.asyncIterator]();

        try {
          // A model that has not produced anything within its budget is given
          // up on while it still might answer, if another model is left to
          // try: a saturated model can take longer to say so than a live
          // answer can wait (17 s for a `503` on 2026-10-05). The last model
          // gets no per-model budget; the caller's own deadline still applies.
          const first =
            next === undefined ? await iterator.next() : await withinBudget(iterator, budgetMs);
          if (first === "timeout") {
            attempt.abort();
            void iterator.return?.(undefined).catch(() => {});
            log("warn", "provider.fallback", { model, nextModel: next, reason: "slow" });
            continue;
          }

          let yielded = false;
          let result: IteratorResult<ProviderStreamEvent> = first;
          while (!result.done) {
            const event = result.value;
            const failure = adapter.lastFailure;
            const retryable =
              event.type === "error" &&
              !yielded &&
              next !== undefined &&
              !signal?.aborted &&
              failure !== null &&
              failure !== "other";
            if (retryable) {
              log("warn", "provider.fallback", { model, nextModel: next, reason: failure });
              break;
            }
            yielded = true;
            yield event;
            if (event.type === "done") {
              if (index > 0)
                log("info", "provider.answered_by", { model, requestedModel: request.model });
              return;
            }
            if (event.type === "error") return;
            result = await iterator.next();
          }
        } finally {
          signal?.removeEventListener("abort", onCallerAbort);
        }
      }
    },
  };
}

/**
 * `@tanstack/ai`'s `chat()` takes an `AbortController`, not a bare
 * `AbortSignal` — this small adapter lets `ProviderPort.sendToProvider`'s
 * own signature (an `AbortSignal`, the platform-standard cancellation
 * primitive) stay independent of that detail. Aborting the returned
 * controller when the original signal aborts is the only wiring needed.
 */
function abortControllerFromSignal(signal: AbortSignal): AbortController {
  const controller = new AbortController();
  if (signal.aborted) {
    controller.abort();
  } else {
    signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  return controller;
}
