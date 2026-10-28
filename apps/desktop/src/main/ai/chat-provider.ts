/**
 * What every `@tanstack/ai`-backed provider shares: translating `chat()`'s
 * AG-UI event stream into this product's own `ProviderStreamEvent` union, the
 * one safe tool, and the model chain that answers from the next model when one
 * fails or stays silent (ADR-0026's amendments). `gemini-provider.ts`,
 * `openai-provider.ts` and `anthropic-provider.ts` each supply only their
 * adapter and how to read a failure.
 */

import { searchProfileNotes } from "@invisible-assistant/overlay-core/profile-notes-tool";
import type {
  ProviderMessage,
  ProviderRequest,
  ProviderStreamEvent,
  ProviderUsage,
} from "@invisible-assistant/overlay-core/provider-port";
import { randomUUID } from "node:crypto";
import { chat, fromSpecTokenUsage, toolDefinition } from "@tanstack/ai";
import type { AnyTextAdapter, ChatMiddleware, ModelMessage } from "@tanstack/ai";
import { z } from "zod";
import { log } from "../observability/log";
import { BLOCKED_ANSWER_MESSAGE, EMPTY_ANSWER_MESSAGE } from "./answer-messages";

/**
 * Why a model failed, as far as choosing what to do next goes. `other` would
 * fail the same way on any model, and so would `blocked`: the provider stated
 * it will not answer this request, and the same prompt is expected to be
 * blocked again. `empty` is a completion with nothing in it and no stated
 * reason, worth one more model (ADR-0034 D3).
 */
export type ModelFailureKind =
  | "retired"
  | "overloaded"
  | "rate-limited"
  | "empty"
  | "blocked"
  | "other";

export { BLOCKED_ANSWER_MESSAGE, EMPTY_ANSWER_MESSAGE } from "./answer-messages";

/**
 * The failure kinds `runChat` and the adapters decide on their own, carried
 * as the `RUN_ERROR` code; `null` for any other code, which the provider's
 * own classifier reads.
 */
export function chatFailureKind(code: string | undefined): "empty" | "blocked" | null {
  if (code === "empty") return "empty";
  if (code === "blocked") return "blocked";
  return null;
}

/** Whether a failed model is worth trying the next model of the chain for. */
function isRetryable(failure: ModelFailureKind | null): boolean {
  return failure !== null && failure !== "other" && failure !== "blocked";
}

/**
 * A `RUN_ERROR` that is really a truncation: Anthropic's `max_tokens` stop,
 * and OpenAI's Responses `incomplete` with reason `max_output_tokens`.
 */
function isTruncation(code: string | undefined, message: string): boolean {
  return code === "max_tokens" || (code === "incomplete" && message === "max_output_tokens");
}

/** OpenAI's Responses `incomplete` with reason `content_filter`: a stated block. */
function isContentFilter(code: string | undefined, message: string): boolean {
  return code === "incomplete" && message === "content_filter";
}

/**
 * How long one model in the chain may stay silent before the next is tried.
 * A live answer thinks at `low`, so its first word normally lands within a
 * couple of seconds; an explanation (`high`) or a recap/digest (`medium`),
 * both from the answering registry (ADR-0071), thinks longer before writing
 * anything. ADR-0040's per-effort waits are not implemented: every non-`low`
 * request gets the same budget.
 */
export function firstChunkBudgetMs(
  effort: ProviderRequest["reasoningEffort"],
  override?: number,
): number {
  if (override !== undefined) return override;
  return effort === "low" ? 6_000 : 20_000;
}

/**
 * The iterator's first result, `"timeout"` if it takes longer than
 * `budgetMs`, or `"aborted"` as soon as the caller's `signal` aborts (spec
 * D1). The pending `next()` is left to settle on its own after either, with
 * its rejection swallowed, since the attempt is abandoned.
 */
async function withinBudget<T>(
  iterator: AsyncIterator<T>,
  budgetMs: number,
  signal: AbortSignal | undefined,
): Promise<IteratorResult<T> | "timeout" | "aborted"> {
  if (signal?.aborted) return "aborted";
  const pending = iterator.next();
  pending.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), budgetMs);
  });
  const aborted = new Promise<"aborted">((resolve) => {
    onAbort = () => resolve("aborted");
    signal?.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([pending, timeout, aborted]);
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
}

export function buildSearchProfileNotesTool(profilesRoot: string, profileSlug: string) {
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
  promptTokensDetails?: { cachedTokens?: number; cacheWriteTokens?: number };
  completionTokensDetails?: { reasoningTokens?: number };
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
    ...(tanstackUsage.promptTokensDetails?.cacheWriteTokens !== undefined
      ? { cacheWriteTokens: tanstackUsage.promptTokensDetails.cacheWriteTokens }
      : {}),
    ...(tanstackUsage.completionTokensDetails?.reasoningTokens !== undefined
      ? { reasoningTokens: tanstackUsage.completionTokensDetails.reasoningTokens }
      : {}),
  };
}

/** Maps one `RUN_FINISHED` event's usage onto {@link ProviderUsage}; {@link toProviderUsage} unless a provider needs more. */
export type UsageMapper = (usage: unknown) => ProviderUsage | undefined;

/**
 * Adds up the usage of every turn of one run (ADR-0041). A tool-calling Ask
 * makes one provider call per turn, and each call re-sends the whole stable
 * prefix, so keeping only the last turn's usage hid most of what the run
 * cost. A field is summed only over the turns that reported it and stays
 * absent when none did, so "unreported" never turns into a zero. `turns`
 * counts the turns whose usage was summed; `undefined` when none reported.
 */
export function sumProviderUsage(
  turns: ReadonlyArray<ProviderUsage | undefined>,
): ProviderUsage | undefined {
  const reported = turns.filter((turn): turn is ProviderUsage => turn !== undefined);
  if (reported.length === 0) return undefined;
  const sumOptional = (
    field: "cachedTokens" | "cacheWriteTokens" | "reasoningTokens",
  ): { [K in typeof field]?: number } => {
    const values = reported.flatMap((turn) => (turn[field] === undefined ? [] : [turn[field]]));
    return values.length === 0 ? {} : { [field]: values.reduce((a, b) => a + b, 0) };
  };
  return {
    inputTokens: reported.reduce((sum, turn) => sum + turn.inputTokens, 0),
    outputTokens: reported.reduce((sum, turn) => sum + turn.outputTokens, 0),
    totalTokens: reported.reduce((sum, turn) => sum + turn.totalTokens, 0),
    ...sumOptional("cachedTokens"),
    ...sumOptional("cacheWriteTokens"),
    ...sumOptional("reasoningTokens"),
    turns: reported.length,
  };
}

export function toModelMessage(message: ProviderMessage): ModelMessage {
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
 * A `RUN_FINISHED` event's finish reason. `chat()` strips every event to the
 * AG-UI spec on its way out, which moves `finishReason` from the top level
 * into `metadata.tanstack` (`@tanstack/ai` 0.64.1, strip-to-spec middleware),
 * so reading only the top level saw every run as `stop`: a length stop never
 * became `length` and a content filter was never noticed.
 */
function finishReasonOf(event: object): unknown {
  if ("finishReason" in event && event.finishReason != null) return event.finishReason;
  const metadata = "metadata" in event ? event.metadata : undefined;
  if (typeof metadata !== "object" || metadata === null || !("tanstack" in metadata)) {
    return undefined;
  }
  const tanstack = metadata.tanstack;
  return typeof tanstack === "object" && tanstack !== null && "finishReason" in tanstack
    ? tanstack.finishReason
    : undefined;
}

/**
 * One `chat()` run on one adapter, as `ProviderStreamEvent`s. `onRunError`
 * receives the raw `RUN_ERROR` message (and code, when the adapter sends one)
 * and returns the message the caller should see instead, or `undefined` to
 * pass it through. For the `empty` and `blocked` endings `runChat` decides on
 * its own, the message is already a product sentence, and `endedBy` is
 * `"length"` when the empty answer was a length stop before any text (thinking
 * used up the output ceiling): the chain treats it as any other `empty`, and a
 * key test can still say why (spec 2026-10-13 thinking models, D11).
 * `systemPromptMetadata`, when given, travels with the
 * system prompt (the stable prefix) for an adapter that reads per-prompt
 * metadata — Anthropic's marks it with `cache_control` (ADR-0031).
 * `middleware` runs inside `chat()`, so what it drops or rewrites never reaches
 * the text this function accumulates (the local `<think>` guard, ADR-0087).
 */
export async function* runChat(
  adapter: AnyTextAdapter,
  request: ProviderRequest,
  tools: ReadonlyArray<ReturnType<typeof buildSearchProfileNotesTool>>,
  signal: AbortSignal | undefined,
  modelOptions?: Record<string, unknown>,
  onRunError?: (
    message: string,
    code: string | undefined,
    endedBy?: "length",
  ) => string | undefined,
  systemPromptMetadata?: Record<string, unknown>,
  usageMapper: UsageMapper = toProviderUsage,
  middleware: ChatMiddleware[] = [],
): AsyncGenerator<ProviderStreamEvent> {
  const stream = chat({
    adapter,
    // 1.0 requires a thread id. An Ask is one run, so its trace id names the
    // thread and TanStack's own logs line up with ours.
    threadId: request.traceId ?? randomUUID(),
    ...(modelOptions ? { modelOptions } : {}),
    // 1.0 takes effort as `reasoning` and maps it per provider: OpenAI's
    // `reasoning.effort`, Claude's `output_config.effort` (it drops a raw
    // `output_config` in `modelOptions`). `summary: false` keeps the thinking
    // text off the wire, as before: the app streams answers only.
    ...(request.reasoningEffort
      ? { reasoning: { level: request.reasoningEffort, summary: false } }
      : {}),
    systemPrompts: [
      systemPromptMetadata
        ? { content: request.systemPrompt, metadata: systemPromptMetadata }
        : request.systemPrompt,
    ],
    messages: request.messages.map(toModelMessage),
    tools,
    ...(middleware.length > 0 ? { middleware } : {}),
    ...(signal ? { abortController: abortControllerFromSignal(signal) } : {}),
  });

  const model = adapter.model;
  let accumulatedText = "";
  let lastFinishReason: "stop" | "length" = "stop";
  const turnUsages: Array<ProviderUsage | undefined> = [];
  // The run's usage so far, summed over every turn that reported it (ADR-0041).
  const usageSoFar = (): { usage?: ProviderUsage } => {
    const usage = sumProviderUsage(turnUsages);
    return usage !== undefined ? { usage } : {};
  };
  let sawToolCall = false;
  let blockedMidAnswer = false;
  // Tool turns (D4): a later turn's text starts after a paragraph break, sent
  // as a delta too so `done.text` equals what was shown (spec I3).
  let turnEnded = false;
  const separatorBeforeNextTurn = function* (): Generator<ProviderStreamEvent> {
    if (!turnEnded) return;
    turnEnded = false;
    if (accumulatedText.length === 0 || accumulatedText.endsWith("\n\n")) return;
    const separator = accumulatedText.endsWith("\n") ? "\n" : "\n\n";
    accumulatedText += separator;
    yield { type: "text-delta", text: separator };
  };
  const failWith = (message: string, code: string, endedBy?: "length"): ProviderStreamEvent => ({
    type: "error",
    message:
      (endedBy ? onRunError?.(message, code, endedBy) : onRunError?.(message, code)) ?? message,
    model,
  });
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
      if (event.delta.length === 0) continue;
      yield* separatorBeforeNextTurn();
      accumulatedText += event.delta;
      yield { type: "text-delta", text: event.delta };
    } else if (event.type === "TOOL_CALL_START" && "toolCallId" in event) {
      sawToolCall = true;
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
      turnEnded = true;
      const finishReason = finishReasonOf(event);
      if (finishReason === "length") lastFinishReason = "length";
      if (finishReason === "content_filter") blockedMidAnswer = true;
      // A tool-calling run emits one RUN_FINISHED per turn, each billed on
      // its own: all of them are summed into `done` (ADR-0041).
      turnUsages.push("usage" in event ? usageMapper(event.usage) : undefined);
    } else if (event.type === "RUN_ERROR") {
      const message = "message" in event ? String(event.message) : "Unknown provider error.";
      const code = "code" in event && event.code !== undefined ? String(event.code) : undefined;
      if (signal?.aborted) return;
      // A truncation is not an outage: what arrived is kept (ADR-0034 D3).
      if (isTruncation(code, message)) {
        if (accumulatedText.length === 0) {
          yield failWith(EMPTY_ANSWER_MESSAGE, "empty", "length");
          return;
        }
        // The turns that did finish were billed, so their usage is kept.
        yield {
          type: "done",
          text: accumulatedText,
          finishReason: "length",
          model,
          ...usageSoFar(),
        };
        return;
      }
      if (isContentFilter(code, message)) {
        if (accumulatedText.length === 0) {
          yield failWith(BLOCKED_ANSWER_MESSAGE, "blocked");
          return;
        }
        log("warn", "provider.blocked_mid_answer", {
          model,
          ...(request.traceId ? { traceId: request.traceId } : {}),
        });
        yield { type: "done", text: accumulatedText, finishReason: "stop", model, ...usageSoFar() };
        return;
      }
      yield { type: "error", message: onRunError?.(message, code) ?? message, model };
      return;
    }
  }

  // `chat()` stops silently once aborted (no RUN_ERROR), which would read as
  // a finished run here. An aborted stream ends without a terminal; the
  // caller synthesises `cancelled` (ADR-0034 D2).
  if (signal?.aborted) return;

  // Nothing came back and nothing was called: not an answer (ADR-0034 D3).
  if (accumulatedText.length === 0 && !sawToolCall) {
    yield blockedMidAnswer
      ? failWith(BLOCKED_ANSWER_MESSAGE, "blocked")
      : failWith(
          EMPTY_ANSWER_MESSAGE,
          "empty",
          lastFinishReason === "length" ? "length" : undefined,
        );
    return;
  }
  if (blockedMidAnswer) {
    log("warn", "provider.blocked_mid_answer", {
      model,
      ...(request.traceId ? { traceId: request.traceId } : {}),
    });
  }

  yield {
    type: "done",
    text: accumulatedText,
    finishReason: lastFinishReason,
    model,
    ...usageSoFar(),
  };
}

/** One model's attempt, as the chain sees it. */
export interface ModelAttempt {
  events: AsyncIterator<ProviderStreamEvent>;
  /** Why the attempt failed, read once it has yielded an `error`; `null` if it has not. */
  failure: () => ModelFailureKind | null;
}

/**
 * Coalesces over `chain`: the first model that answers wins. It moves to the
 * next model when one fails for a reason of its own (retired, overloaded,
 * rate-limited) or stays silent past its first-chunk budget, and only while
 * nothing has been yielded — once text or a tool call has reached the caller,
 * a second model would repeat or contradict it, so the error stands. The last
 * model gets no per-model budget; the caller's own deadline still applies.
 */
export async function* coalesceModels(options: {
  chain: readonly string[];
  requestedModel: string;
  budgetMs: number;
  signal: AbortSignal | undefined;
  attempt: (model: string, signal: AbortSignal) => ModelAttempt;
  /** `ProviderRequest.traceId`, put on the chain's own log records. */
  traceId?: string;
}): AsyncGenerator<ProviderStreamEvent> {
  const { chain, signal } = options;
  const trace = options.traceId ? { traceId: options.traceId } : {};
  for (const [index, model] of chain.entries()) {
    const next = chain[index + 1];
    // Each attempt gets its own controller, so a model that is given up on can
    // be aborted without aborting the caller's run.
    const controller = new AbortController();
    const onCallerAbort = (): void => controller.abort();
    if (signal?.aborted) controller.abort();
    else signal?.addEventListener("abort", onCallerAbort, { once: true });
    const attempt = options.attempt(model, controller.signal);
    const iterator = attempt.events;

    try {
      // A saturated model can take longer to say so than a live answer can
      // wait (17 s for a `503` on 2026-10-05), so a silent one is given up on
      // while another model is left to try.
      const first =
        next === undefined
          ? await iterator.next()
          : await withinBudget(iterator, options.budgetMs, signal);
      if (first === "aborted") return;
      if (first === "timeout") {
        log("warn", "provider.fallback", { model, nextModel: next, reason: "slow", ...trace });
        continue;
      }

      let yielded = false;
      let result: IteratorResult<ProviderStreamEvent> = first;
      while (!result.done) {
        const event = result.value;
        const failure = attempt.failure();
        const retryable =
          event.type === "error" &&
          !yielded &&
          next !== undefined &&
          !signal?.aborted &&
          isRetryable(failure);
        if (retryable) {
          log("warn", "provider.fallback", { model, nextModel: next, reason: failure, ...trace });
          break;
        }
        yielded = true;
        yield event;
        if (event.type === "done" || event.type === "error") {
          // Ties a fallback's record to the run it served, whichever way it
          // ended (ADR-0034 D4).
          if (index > 0) {
            log("info", "provider.answered_by", {
              model,
              requestedModel: options.requestedModel,
              outcome: event.type,
              ...trace,
            });
          }
          return;
        }
        result = await iterator.next();
      }
    } finally {
      signal?.removeEventListener("abort", onCallerAbort);
      // Every way out of an attempt — a normal finish, a fallback, a slow
      // give-up, or a consumer that stopped pulling — aborts it and closes its
      // stream, so no abandoned request keeps running (spec D1). Both are
      // no-ops on an attempt that already finished.
      controller.abort();
      void iterator.return?.(undefined)?.catch(() => {});
    }
  }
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
