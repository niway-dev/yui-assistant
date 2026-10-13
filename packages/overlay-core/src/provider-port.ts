/**
 * The provider port (`docs/execution-plan.md` Phase 8; `09-reimplementation-reference.md`
 * §6: "`src/core/session.js` takes `sendToProvider` as an injected function.
 * That single seam is what lets the provider change without touching the
 * memory logic... in TypeScript it becomes the port interface that each
 * provider adapter implements").
 *
 * This module is deliberately **not** shaped after any specific model SDK or
 * chat framework — not TanStack AI's AG-UI event protocol, not Gemini's own
 * response shape. A concrete adapter (`apps/desktop/src/main/ai/gemini-provider.ts`)
 * is free to use whatever SDK/runtime it wants internally; all that crosses
 * back into this pure package's own event shape is this small, product-owned
 * union. That is what "the provider change without touching the memory
 * logic" means in practice: swapping Gemini for a different cloud provider,
 * or later a local model (Phase 11), only ever means writing a new
 * `ProviderPort` implementation — nothing that calls `sendToProvider` needs
 * to change.
 */

/** A single request/response turn's content. Kept intentionally small: text plus one optional image, matching what this product's payload contract (`payload.ts`) and volatile suffix ever attach. */
export interface ProviderTextPart {
  type: "text";
  text: string;
}

export interface ProviderImagePart {
  type: "image";
  /** e.g. "image/png" — whatever the screenshot store actually wrote. */
  mimeType: string;
  /** Base64-encoded image bytes. Never a data: URL, never a file path — the adapter decides how its SDK wants the bytes. */
  base64Data: string;
}

export type ProviderContentPart = ProviderTextPart | ProviderImagePart;

/**
 * Billed token totals for one run, when the provider reports them. "Run" means
 * everything one request cost: a tool-calling Ask makes several provider calls
 * (`turns`), and every field sums them all (ADR-0041).
 *
 * `usage` on {@link ProviderStreamEvent}'s `done` case stays *optional* rather
 * than defaulting to a zero-filled object: "the provider did not report usage"
 * and "the provider reported zero" are different claims, and a consumer
 * (the Ask lifecycle log) must be able to tell them apart — it records `null`,
 * never `0`, for the former. The same holds field by field: an optional field
 * is absent when the provider does not report it.
 */
export interface ProviderUsage {
  /** Every input token billed: uncached, cache read and cache write together. */
  inputTokens: number;
  /** Every output token billed: the visible answer and the reasoning behind it. */
  outputTokens: number;
  totalTokens: number;
  /** Subset of `inputTokens` read from a prompt cache, when the provider reports one. */
  cachedTokens?: number;
  /** Subset of `inputTokens` written to a prompt cache (Anthropic, OpenAI). */
  cacheWriteTokens?: number;
  /** Subset of `outputTokens` spent thinking, when the provider reports it. */
  reasoningTokens?: number;
  /** Provider calls summed into this record: 1 for a plain answer, more after tool round trips. */
  turns?: number;
}

export interface ProviderMessage {
  role: "user" | "assistant";
  content: string | ProviderContentPart[];
}

export interface ProviderRequest {
  /** The concrete model identifier to use for this call — already resolved by `reasoning-selection.ts` before this request is built. */
  model: string;
  /** The assembled stable prefix (`payload.ts`'s `assembleStablePrefix`) — sent as the system prompt/instruction, the slot prompt caching (ADR-0007) targets. */
  systemPrompt: string;
  /** The conversation turn(s) to send. v1 sends exactly one user message per Ask (D15: "a single entry point for asking") — this stays an array so a future multi-turn Ask can extend it without a port-shape change. */
  messages: ProviderMessage[];
  /**
   * How much the model may think before it answers, for a provider that
   * exposes the knob. `low` for live answers, where the first word has to
   * arrive within seconds; `medium` for work nobody watches word by word
   * (recaps, digests); `high` for an explanation the person asked for, where
   * depth matters more than speed. Absent: the provider's own default, which
   * differs (`high` on Sonnet 5.5, `medium` elsewhere). Each cloud provider
   * maps these three values one to one; a provider without the knob ignores
   * it. Never `minimal`, which Gemini 3.8 Flash rejects.
   */
  reasoningEffort?: "low" | "medium" | "high";
  /**
   * An opaque id of the caller's run (the `askId`, `explanationId`, `recapId`)
   * that the model chain and adapters put on their log records, so a fallback
   * can be tied to its Ask (ADR-0034 D4). Never sent to a provider.
   */
  traceId?: string;
}

/**
 * The provider's response, as a stream of small, product-owned events. A
 * concrete adapter emits these regardless of what its own SDK's streaming
 * shape looks like.
 */
export type ProviderStreamEvent =
  | { type: "text-delta"; text: string }
  | { type: "tool-call"; toolCallId: string; toolName: string; input: unknown }
  | { type: "tool-result"; toolCallId: string; toolName: string; output: unknown }
  | {
      type: "done";
      text: string;
      finishReason: "stop" | "length";
      /**
       * The model whose attempt produced this answer — not necessarily
       * `request.model` once a model chain fell back (ADR-0034 D1). Every
       * consumer records this one as the model of the answer.
       */
      model: string;
      usage?: ProviderUsage;
    }
  | {
      type: "error";
      message: string;
      /** The model whose attempt failed, when one was running. */
      model?: string;
    };

export function isTextDeltaEvent(
  event: ProviderStreamEvent,
): event is Extract<ProviderStreamEvent, { type: "text-delta" }> {
  return event.type === "text-delta";
}

export function isToolCallEvent(
  event: ProviderStreamEvent,
): event is Extract<ProviderStreamEvent, { type: "tool-call" }> {
  return event.type === "tool-call";
}

export function isToolResultEvent(
  event: ProviderStreamEvent,
): event is Extract<ProviderStreamEvent, { type: "tool-result" }> {
  return event.type === "tool-result";
}

export function isDoneEvent(
  event: ProviderStreamEvent,
): event is Extract<ProviderStreamEvent, { type: "done" }> {
  return event.type === "done";
}

export function isErrorEvent(
  event: ProviderStreamEvent,
): event is Extract<ProviderStreamEvent, { type: "error" }> {
  return event.type === "error";
}

/**
 * The port every concrete provider adapter implements. `signal`, when
 * provided and already aborted or later aborted, lets a caller cancel an
 * in-flight call. Once it has aborted, an implementation yields nothing
 * further — `done` included; the caller reports the cancellation
 * (ADR-0034 D2). A completion with no text and no tool call is an `error`,
 * never a `done` (ADR-0034 D3).
 */
export interface ProviderPort {
  sendToProvider(
    request: ProviderRequest,
    signal?: AbortSignal,
  ): AsyncIterable<ProviderStreamEvent>;
}

/**
 * Drains a `ProviderPort`'s stream and reconstructs the final accumulated
 * text plus every tool call/result observed along the way — a small, pure
 * helper so callers (and tests) do not each hand-roll the same accumulation
 * loop. Throws if the stream ends on an `error` event, or ends without ever
 * reaching a terminal (`done`/`error`) event at all.
 */
export interface CollectedProviderResponse {
  text: string;
  finishReason: "stop" | "length";
  /** The model that produced the text — see `done.model`. */
  model: string;
  toolCalls: Array<{ toolCallId: string; toolName: string; input: unknown }>;
  toolResults: Array<{ toolCallId: string; toolName: string; output: unknown }>;
  /** Absent, not zero-filled, when the provider reported no usage — see {@link ProviderUsage}. */
  usage?: ProviderUsage;
}

/**
 * Thrown by {@link collectProviderResponse} when the stream stopped because
 * its caller's signal aborted — a cancellation, not a malformed adapter. A
 * port yields no terminal once aborted (ADR-0034 D2), so without the signal
 * the two would read the same.
 */
export class ProviderCancelledError extends Error {
  constructor() {
    super("provider-port.ts: the request was cancelled");
    this.name = "ProviderCancelledError";
  }
}

export async function collectProviderResponse(
  events: AsyncIterable<ProviderStreamEvent>,
  options: { signal?: AbortSignal } = {},
): Promise<CollectedProviderResponse> {
  const toolCalls: CollectedProviderResponse["toolCalls"] = [];
  const toolResults: CollectedProviderResponse["toolResults"] = [];

  for await (const event of events) {
    if (options.signal?.aborted) throw new ProviderCancelledError();
    if (isTextDeltaEvent(event)) {
      // Deltas are for a live caller (streamed display); the `done` event's
      // own `text` field is the authoritative final text a well-behaved
      // `ProviderPort` implementation always includes, so nothing needs
      // accumulating here.
    } else if (isToolCallEvent(event)) {
      toolCalls.push({
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        input: event.input,
      });
    } else if (isToolResultEvent(event)) {
      toolResults.push({
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        output: event.output,
      });
    } else if (isDoneEvent(event)) {
      return {
        text: event.text,
        finishReason: event.finishReason,
        model: event.model,
        toolCalls,
        toolResults,
        ...(event.usage !== undefined ? { usage: event.usage } : {}),
      };
    } else if (isErrorEvent(event)) {
      throw new Error(event.message);
    }
  }

  if (options.signal?.aborted) throw new ProviderCancelledError();
  throw new Error("provider-port.ts: stream ended without a done or error event");
}
