/**
 * Our own hand-written TanStack AI `TextAdapter` for Gemini — implemented
 * against Google's real, current Gemini API SDK shape (`@google/genai`'s own
 * README and shipped types, fetched directly; see `gemini-sdk-types.ts`'s
 * doc comment) and against `@tanstack/ai`'s own real, current `TextAdapter`
 * interface (`@tanstack/ai/adapters`' `chat/adapter.ts`, read directly from
 * the installed package — not guessed at).
 *
 * Deliberately narrower than a general-purpose provider package: no
 * structured output, no reasoning/thinking-token support, no video
 * Interactions-API path — this product's only reasoning need is a
 * single-turn Ask that may make at most one round of tool calls (the one
 * safe tool, `searchProfileNotes`), so this adapter implements exactly that:
 * text streaming plus one tool-call shape. `structuredOutput` throws — this
 * product never asks for schema-constrained output.
 *
 * `chatStream` is called once per turn by `@tanstack/ai`'s own agent loop
 * (`chat()`); the loop — not this adapter — is what re-invokes `chatStream`
 * with the tool's result appended to `messages` after executing a
 * server-registered tool. This adapter only ever needs to translate ONE
 * Gemini call's response into AG-UI events per invocation.
 */

import { convertSchemaToJsonSchema, EventType } from "@tanstack/ai";
import type {
  AdapterYieldChunk,
  AnyTextAdapter,
  AnyTool,
  ModelMessage,
  TextOptions,
} from "@tanstack/ai";
import type { StructuredOutputOptions, StructuredOutputResult } from "@tanstack/ai/adapters";
import type { ProviderRequest } from "@invisible-assistant/overlay-core/provider-port";
import { log, logError } from "../observability/log";
import { BLOCKED_ANSWER_MESSAGE, EMPTY_ANSWER_MESSAGE } from "./answer-messages";
import type {
  GeminiContent,
  GeminiContentPart,
  GeminiFunctionDeclaration,
  GeminiPart,
  GeminiSdkClient,
  GeminiStreamChunk,
  GeminiUsageMetadata,
} from "./gemini-sdk-types";

/**
 * Maps Gemini's own usage report onto `@tanstack/ai`'s "tanstack-shaped"
 * `TokenUsage` (identified by `isTanstackUsage` — a plain object carrying
 * `promptTokens` — as opposed to the AG-UI spec's `SpecTokenUsage[]` array
 * form). The engine's `normalizeStreamChunk` converts this into the spec
 * form on the way out, so a caller reading the resulting `RUN_FINISHED`
 * event sees `usage` in the array shape, not this one.
 *
 * `undefined` when Gemini reported nothing on any chunk, or when it reported
 * some counts but not all three core ones — never a zero-filled or
 * partially-fabricated object: "no usage reported" and "usage of zero" are
 * different claims at field level too (`provider-port.ts`'s own
 * `ProviderUsage` doc comment), so a missing `promptTokenCount` /
 * `candidatesTokenCount` / `totalTokenCount` is never coerced to `0`.
 * `totalTokenCount` specifically is never derived from the other two either —
 * Gemini's total can include thinking tokens billed separately, so a summed
 * total would read as authoritative while being fabricated. A missing total
 * means no usage report at all, not a guessed one.
 */
function toTanstackUsage(metadata: GeminiUsageMetadata | undefined):
  | {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      promptTokensDetails?: { cachedTokens: number };
      completionTokensDetails?: { reasoningTokens: number };
    }
  | undefined {
  if (!metadata) return undefined;
  const {
    promptTokenCount,
    candidatesTokenCount,
    totalTokenCount,
    cachedContentTokenCount,
    thoughtsTokenCount,
  } = metadata;
  if (
    typeof promptTokenCount !== "number" ||
    typeof candidatesTokenCount !== "number" ||
    typeof totalTokenCount !== "number"
  ) {
    return undefined;
  }
  return {
    promptTokens: promptTokenCount,
    // Thinking is billed as output but is not part of `candidatesTokenCount`
    // (ADR-0041); `totalTokenCount` already includes it.
    completionTokens: candidatesTokenCount + (thoughtsTokenCount ?? 0),
    totalTokens: totalTokenCount,
    ...(cachedContentTokenCount !== undefined
      ? { promptTokensDetails: { cachedTokens: cachedContentTokenCount } }
      : {}),
    ...(thoughtsTokenCount !== undefined
      ? { completionTokensDetails: { reasoningTokens: thoughtsTokenCount } }
      : {}),
  };
}

export interface GeminiTextAdapterConfig {
  client: GeminiSdkClient;
  /** `ProviderRequest.reasoningEffort`, mapped to Gemini 3's `thinkingLevel`. */
  reasoningEffort?: ProviderRequest["reasoningEffort"];
  /** `ProviderRequest.traceId`, put on this adapter's log records (ADR-0034 D4). */
  traceId?: string;
}

/**
 * Gemini finish reasons that state the provider will not answer: a safety,
 * recitation or policy block (`@google/genai` `FinishReason`).
 */
const BLOCKING_FINISH_REASONS: ReadonlySet<string> = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
]);

/**
 * The thinking level to send, or `undefined` to send none. Measured on
 * 2026-10-01: `gemini-3.5-flash` at its default level spent 540–660 hidden
 * thinking tokens and 6.5–10.6 s before the first visible word of a simple
 * interview answer, and an Explain thought past the 20 s first-chunk deadline.
 * Flash-Lite models reported no thinking tokens at all: Google documents a
 * default of `minimal` for them, which is what `low` already means here.
 * Decision record: `docs/adr/0039-gemini-default-returns-to-gemini-3-8-flash.md`
 * (on the specs branch, PR #102).
 */
export function geminiThinkingLevel(
  model: string,
  effort: ProviderRequest["reasoningEffort"],
): "low" | "medium" | "high" | undefined {
  if (effort === undefined) return undefined;
  // `thinkingLevel` exists on Gemini 3 and later. Gemini 2.5 answers it with a
  // 400 ("use thinkingBudget instead"), so a profile override that names a 1.x
  // or 2.x model gets no knob at all (ADR-0039).
  if (/^gemini-[12]\./i.test(model)) return undefined;
  // Flash-Lite thinks at `minimal` by default, which is what `low` asks for,
  // so `low` sends nothing; the higher levels are accepted and are sent.
  if (model.includes("-lite") && effort === "low") return undefined;
  return effort;
}

/**
 * Why a Gemini call failed, as far as choosing what to do next goes. The first
 * three are failures of *this model* that another model may not share, so the
 * provider moves down its model chain on them; `other` (a bad key, a rejected
 * request, a network failure) would fail the same way on any model.
 */
export type GeminiFailureKind = "retired" | "overloaded" | "rate-limited" | "blocked" | "other";

/**
 * A project spending cap answers `429 RESOURCE_EXHAUSTED` too, but the cap
 * belongs to the key's project, so every model in the chain fails the same way
 * and "try again shortly" is false. Deliberately narrow: Google's ordinary
 * per-model quota 429 also says "check your plan and billing details", so
 * `billing` alone must not match. `ADR-0027` logs the raw error either way, so
 * a miss shows up in the log.
 *
 * This is the one place a classifier reads prose (answer-stream spec D9 reads
 * codes and statuses only): Google gives the cap the same `429` and
 * `RESOURCE_EXHAUSTED` status as an ordinary per-model quota, and no other
 * field tells them apart. So the wording is read only once the status already
 * says "quota": a `400` or `503` whose text mentions a spending cap is
 * classified by its status, never as a cap.
 */
const SPENDING_CAP = /spending cap|spend(?:ing)? limit|enforced_spend_limit/i;
const QUOTA_EXHAUSTED = /\b429\b|RESOURCE_EXHAUSTED|Too Many Requests/i;
const GEMINI_SPENDING_LIMIT_MESSAGE =
  "Gemini has reached the spending limit set for this project. Raise it in Google AI Studio, then try again.";

function isSpendingCap(raw: string): boolean {
  return QUOTA_EXHAUSTED.test(raw) && SPENDING_CAP.test(raw);
}

export function classifyGeminiError(error: unknown): GeminiFailureKind {
  const raw = error instanceof Error ? error.message : String(error);
  if (isSpendingCap(raw)) return "other";
  if (QUOTA_EXHAUSTED.test(raw)) return "rate-limited";
  if (/\b404\b|NOT_FOUND|no longer available/i.test(raw)) return "retired";
  if (/\b50[03]\b|UNAVAILABLE|INTERNAL|high demand|overloaded/i.test(raw)) return "overloaded";
  return "other";
}

/**
 * Gemini returns quota failures as a nested JSON string. That is useful to a
 * log, but hostile in a live-call UI; turn the known, recoverable 429 into an
 * action a person can take and never leak the provider payload to them.
 */
export function friendlyGeminiError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (isSpendingCap(raw)) return GEMINI_SPENDING_LIMIT_MESSAGE;
  if (QUOTA_EXHAUSTED.test(raw)) {
    const retry = /retry(?:\s+in\s+|Delay[^0-9]*)(\d+(?:\.\d+)?)\s*(?:seconds?|s)\b/i.exec(raw);
    const seconds = retry?.[1] ? Math.max(1, Math.ceil(Number(retry[1]))) : null;
    return seconds
      ? `Gemini has reached its request limit. Try again in about ${seconds} seconds.`
      : "Gemini has reached its request limit. Try again shortly, or check your plan and billing.";
  }
  // A retired model never comes back, so "try again" would be a false promise:
  // the fix is a newer app build, not patience.
  if (classifyGeminiError(error) === "retired") {
    return "This Gemini model is no longer available. Update the app to use a current model.";
  }
  return "Gemini is unavailable right now. Try again in a moment.";
}

const GEMINI_RETRY_IN_SECONDS =
  /^Gemini has reached its request limit\. Try again in about \d+ seconds\.$/;

/**
 * Whether `message` is one of the sentences a Gemini failure can be shown as
 * (spec I6's closed set): `friendlyGeminiError`'s outputs, plus the shared
 * empty/blocked sentences.
 */
export function isFriendlyGeminiMessage(message: string): boolean {
  return (
    GEMINI_RETRY_IN_SECONDS.test(message) ||
    [
      "Gemini has reached its request limit. Try again shortly, or check your plan and billing.",
      GEMINI_SPENDING_LIMIT_MESSAGE,
      "This Gemini model is no longer available. Update the app to use a current model.",
      "Gemini is unavailable right now. Try again in a moment.",
      BLOCKED_ANSWER_MESSAGE,
      EMPTY_ANSWER_MESSAGE,
    ].includes(message)
  );
}

/**
 * `chat()`'s engine threads the SAME tool array a caller passed to `chat({tools: [...]})`
 * down into `options.tools` on every `chatStream` call (this is how the
 * engine re-invokes the adapter with the same tools available on a
 * follow-up turn after executing one) — so this adapter derives Gemini's
 * `functionDeclarations` from `options.tools` itself, on every call, rather
 * than baking a fixed tool list in at construction time. Each tool's
 * `inputSchema` (a Zod schema, per "Define tool contracts once with Zod")
 * is converted via `@tanstack/ai`'s own `convertSchemaToJsonSchema` — the
 * same conversion the engine itself uses elsewhere, not a hand-rolled one.
 */
function toGeminiFunctionDeclarations(
  tools: readonly AnyTool[] | undefined,
): GeminiFunctionDeclaration[] {
  if (!tools || tools.length === 0) return [];
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    ...(tool.inputSchema !== undefined
      ? { parametersJsonSchema: convertSchemaToJsonSchema(tool.inputSchema) }
      : {}),
  }));
}

function toGeminiRole(role: ModelMessage["role"]): "user" | "model" {
  return role === "assistant" ? "model" : "user";
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

function contentPartsToGeminiParts(content: ModelMessage["content"]): GeminiContentPart[] {
  if (typeof content === "string") return content.length > 0 ? [{ text: content }] : [];
  if (content === null) return [];
  return content.map((part): GeminiContentPart => {
    if (part.type === "text") return { text: part.content };
    const source = part.source;
    if (source.type === "data") {
      return { inlineData: { mimeType: source.mimeType, data: source.value } };
    }
    // This product only ever attaches locally-read screenshot bytes (a
    // `data:` source, converted before reaching this adapter) — a URL-typed
    // part is not a shape any caller in this codebase produces. Represented
    // defensively rather than silently dropped, so a future caller that does
    // send one gets an honest (if degraded) signal instead of missing input.
    return { text: `[unsupported ${part.type} source: ${source.value}]` };
  });
}

function toGeminiContents(
  messages: ModelMessage[],
  signatures: ReadonlyMap<string, string>,
): GeminiContent[] {
  const contents: GeminiContent[] = [];

  for (const message of messages) {
    if (message.role === "tool") {
      contents.push({
        role: "user",
        parts: [
          {
            functionResponse: {
              name: message.name ?? "unknown_tool",
              response:
                typeof message.content === "string"
                  ? safeJsonParse(message.content)
                  : message.content,
            },
          },
        ],
      });
      continue;
    }

    const parts = contentPartsToGeminiParts(message.content);
    for (const call of message.toolCalls ?? []) {
      // Gemini 3 rejects a replayed function call that lost its signature.
      // Only the first call of a parallel set carries one, so a missing entry
      // is normal and sends nothing.
      const thoughtSignature = signatures.get(call.id);
      parts.push({
        functionCall: {
          name: call.function.name,
          args: safeJsonParse(call.function.arguments) as Record<string, unknown>,
          id: call.id,
        },
        ...(thoughtSignature !== undefined ? { thoughtSignature } : {}),
      });
    }
    if (parts.length === 0) continue;
    contents.push({ role: toGeminiRole(message.role), parts });
  }

  return contents;
}

function extractSystemInstruction(
  options: TextOptions<Record<string, unknown>>,
): string | undefined {
  const prompts = options.systemPrompts ?? [];
  if (prompts.length === 0) return undefined;
  return prompts
    .map((prompt) => (typeof prompt === "string" ? prompt : prompt.content))
    .join("\n\n");
}

function thinkingConfigFor(
  model: string,
  effort: ProviderRequest["reasoningEffort"],
): { thinkingConfig?: { thinkingLevel: "low" | "medium" | "high" } } {
  const thinkingLevel = geminiThinkingLevel(model, effort);
  return thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {};
}

export class GeminiTextAdapter implements AnyTextAdapter {
  readonly kind = "text" as const;
  readonly name = "gemini" as const;
  readonly model: string;
  /** Type-only — never assigned at runtime, matching `@tanstack/ai`'s own `BaseTextAdapter` pattern. */
  declare "~types": AnyTextAdapter["~types"];

  /**
   * Why the last `chatStream` call failed, or `null` if it did not. The
   * `RUN_ERROR` event only carries the friendly sentence, so this is how the
   * provider tells a failure worth retrying on another model from one that is
   * not.
   */
  lastFailure: GeminiFailureKind | null = null;

  /**
   * `thoughtSignature` of each function call the model made, by tool-call id.
   * One adapter instance serves every turn of one `chat()` run
   * (`gemini-provider.ts`), so the signature streamed on turn one is still here
   * when the engine replays that call on turn two.
   */
  private readonly thoughtSignatures = new Map<string, string>();
  /** Counts function calls across the whole run, so an id Gemini did not supply never repeats between turns. */
  private functionCallCount = 0;

  private readonly client: GeminiSdkClient;
  private readonly reasoningEffort: ProviderRequest["reasoningEffort"];
  private readonly trace: { traceId?: string };

  constructor(config: GeminiTextAdapterConfig, model: string) {
    this.client = config.client;
    this.reasoningEffort = config.reasoningEffort;
    this.trace = config.traceId ? { traceId: config.traceId } : {};
    this.model = model;
  }

  async *chatStream(
    options: TextOptions<Record<string, unknown>>,
  ): AsyncIterable<AdapterYieldChunk> {
    const { logger } = options;
    const runId = options.runId ?? `gemini-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const threadId = options.threadId ?? runId;
    const messageId = `${runId}-msg`;
    const functionDeclarations = toGeminiFunctionDeclarations(options.tools);
    // `chat()` hands its abort signal over as `request.signal`. Passed on to
    // the SDK so Cancel and a given-up chain attempt close the connection
    // instead of waiting for Gemini's next chunk (spec D1). Google notes the
    // service may still bill the request; the owner accepted that.
    const signal = options.request?.signal ?? undefined;
    this.lastFailure = null;

    try {
      logger.request(
        `activity=chat provider=gemini model=${this.model} messages=${options.messages.length} tools=${functionDeclarations.length}`,
        { provider: "gemini", model: this.model },
      );

      const stream = await this.client.models.generateContentStream({
        model: this.model,
        contents: toGeminiContents(
          options.messages as unknown as ModelMessage[],
          this.thoughtSignatures,
        ),
        config: {
          ...(extractSystemInstruction(options) !== undefined
            ? { systemInstruction: extractSystemInstruction(options) }
            : {}),
          ...(functionDeclarations.length > 0 ? { tools: [{ functionDeclarations }] } : {}),
          ...thinkingConfigFor(this.model, this.reasoningEffort),
          ...(signal ? { abortSignal: signal } : {}),
        },
      });

      yield* this.processStream(stream, { runId, threadId, messageId, logger, signal });
    } catch (error) {
      // An abort is the caller's own ending, not a provider failure: no
      // terminal, no error record (ADR-0034 D2).
      if (signal?.aborted) return;
      this.lastFailure = classifyGeminiError(error);
      const message = friendlyGeminiError(error);
      // `friendlyGeminiError` is a UI concern: it deliberately collapses
      // every unrecognised failure into one calm sentence, and that sentence
      // is the only thing downstream — `ask-session`'s own `ask.failed`
      // record included — ever sees. Logged here, before the collapse, so a
      // provider failure is diagnosable from the log file at all; without
      // this, "Gemini is unavailable right now" is the whole record and the
      // real cause (a retired model, a rejected tool schema, a bad key) is
      // gone. `logError` redacts on the way out. See ADR-0027.
      logError("gemini.chatStream", error, { model: this.model, ...this.trace });
      logger.errors("gemini.chatStream fatal", { error, source: "gemini.chatStream" });
      yield {
        type: EventType.RUN_ERROR,
        runId,
        model: this.model,
        timestamp: Date.now(),
        message,
        error: { message },
      };
    }
  }

  private async *processStream(
    stream: AsyncIterable<GeminiStreamChunk>,
    ctx: {
      runId: string;
      threadId: string;
      messageId: string;
      logger: TextOptions["logger"];
      signal: AbortSignal | undefined;
    },
  ): AsyncIterable<AdapterYieldChunk> {
    const { runId, threadId, messageId, logger, signal } = ctx;
    let hasEmittedRunStarted = false;
    let hasEmittedTextMessageStart = false;
    let accumulatedContent = "";
    const toolCallOrder: string[] = [];
    const toolCallData = new Map<string, { name: string; args: Record<string, unknown> }>();
    // Gemini's usage counts are cumulative per chunk, not additive across
    // chunks — keep the LAST chunk that carries one, per the provider's own
    // documented behavior.
    let lastUsageMetadata: GeminiUsageMetadata | undefined;
    let promptBlockReason: string | undefined;
    let finished = false;

    for await (const chunk of stream) {
      if (signal?.aborted) return;
      logger.provider("provider=gemini", { chunk });

      if (chunk.usageMetadata) lastUsageMetadata = chunk.usageMetadata;
      if (chunk.promptFeedback?.blockReason) promptBlockReason = chunk.promptFeedback.blockReason;

      if (!hasEmittedRunStarted) {
        hasEmittedRunStarted = true;
        yield {
          type: EventType.RUN_STARTED,
          runId,
          threadId,
          model: this.model,
          timestamp: Date.now(),
        };
      }

      const parts = (chunk.candidates?.[0]?.content?.parts ?? []) as GeminiPart[];

      for (const part of parts) {
        // A thinking part is never answer text. Nothing asks Gemini for thought
        // summaries today (`includeThoughts` is unset), so this is a guard
        // against that changing, not a fix for a leak that happens now.
        if (part.thought === true) continue;

        if (part.text) {
          if (!hasEmittedTextMessageStart) {
            hasEmittedTextMessageStart = true;
            yield {
              type: EventType.TEXT_MESSAGE_START,
              messageId,
              model: this.model,
              timestamp: Date.now(),
              role: "assistant",
            };
          }
          accumulatedContent += part.text;
          yield {
            type: EventType.TEXT_MESSAGE_CONTENT,
            messageId,
            model: this.model,
            timestamp: Date.now(),
            delta: part.text,
            content: accumulatedContent,
          };
        }

        if (part.functionCall) {
          const toolCallId =
            part.functionCall.id ?? `${part.functionCall.name ?? "tool"}-${this.functionCallCount}`;
          if (!toolCallData.has(toolCallId)) {
            this.functionCallCount += 1;
            if (part.thoughtSignature !== undefined) {
              this.thoughtSignatures.set(toolCallId, part.thoughtSignature);
            }
            toolCallOrder.push(toolCallId);
            toolCallData.set(toolCallId, {
              name: part.functionCall.name ?? "",
              args: part.functionCall.args ?? {},
            });
            yield {
              type: EventType.TOOL_CALL_START,
              toolCallId,
              toolCallName: part.functionCall.name ?? "",
              toolName: part.functionCall.name ?? "",
              parentMessageId: messageId,
              model: this.model,
              timestamp: Date.now(),
            };
          }
          const args = toolCallData.get(toolCallId)?.args ?? {};
          const argsJson = JSON.stringify(args);
          yield {
            type: EventType.TOOL_CALL_ARGS,
            toolCallId,
            model: this.model,
            timestamp: Date.now(),
            delta: argsJson,
            args: argsJson,
          };
        }
      }

      const finishReason = chunk.candidates?.[0]?.finishReason;
      if (finishReason) {
        finished = true;
        // A stated block with nothing to show is not a finished run: it is a
        // failure no other model is expected to avoid (ADR-0034 D3).
        if (
          BLOCKING_FINISH_REASONS.has(finishReason) &&
          accumulatedContent.length === 0 &&
          toolCallOrder.length === 0
        ) {
          yield this.blockedRunError(runId, finishReason);
          return;
        }
        if (BLOCKING_FINISH_REASONS.has(finishReason)) {
          log("warn", "provider.blocked_mid_answer", {
            model: this.model,
            reason: finishReason,
            ...this.trace,
          });
        }
        for (const toolCallId of toolCallOrder) {
          const data = toolCallData.get(toolCallId);
          yield {
            type: EventType.TOOL_CALL_END,
            toolCallId,
            toolCallName: data?.name ?? "",
            toolName: data?.name ?? "",
            model: this.model,
            timestamp: Date.now(),
            input: data?.args ?? {},
          };
        }

        if (hasEmittedTextMessageStart) {
          yield {
            type: EventType.TEXT_MESSAGE_END,
            messageId,
            model: this.model,
            timestamp: Date.now(),
          };
        }

        const usage = toTanstackUsage(lastUsageMetadata);
        yield {
          type: EventType.RUN_FINISHED,
          runId,
          threadId,
          model: this.model,
          timestamp: Date.now(),
          finishReason:
            toolCallOrder.length > 0
              ? "tool_calls"
              : finishReason === "MAX_TOKENS"
                ? "length"
                : "stop",
          ...(usage !== undefined ? { usage } : {}),
        };
      }
    }

    // A blocked prompt has no candidates, so no finish reason ever arrived.
    if (!finished && promptBlockReason !== undefined) {
      yield this.blockedRunError(runId, promptBlockReason);
    }
  }

  private blockedRunError(runId: string, reason: string): AdapterYieldChunk {
    this.lastFailure = "blocked";
    log("warn", "gemini.blocked", { model: this.model, reason, ...this.trace });
    return {
      type: EventType.RUN_ERROR,
      runId,
      model: this.model,
      timestamp: Date.now(),
      message: BLOCKED_ANSWER_MESSAGE,
      code: "blocked",
      error: { message: BLOCKED_ANSWER_MESSAGE, code: "blocked" },
    };
  }

  structuredOutput(
    _options: StructuredOutputOptions<Record<string, unknown>>,
  ): Promise<StructuredOutputResult<unknown>> {
    return Promise.reject(
      new Error(
        "GeminiTextAdapter.structuredOutput: this product does not use schema-constrained output.",
      ),
    );
  }
}
