import { llmCatalogEntry } from "@shared/models/llm-catalog";
import type {
  ProviderContentPart,
  ProviderMessage,
  ProviderPort,
  ProviderRequest,
  ProviderStreamEvent,
} from "@invisible-assistant/overlay-core/provider-port";
import { EMPTY_ANSWER_MESSAGE } from "../ai/answer-messages";
import { logError } from "../observability/log";
import {
  LOCAL_CONNECTION_LOST_MESSAGE,
  LOCAL_IMAGE_MESSAGE,
  LOCAL_SERVER_ERROR_MESSAGE,
} from "./local-errors";

/**
 * The concrete local adapter — implements the pure `ProviderPort` over
 * `llama-server`'s OpenAI-compatible `/v1/chat/completions` (ADR-0012),
 * streamed as SSE. Mirrors `gemini-provider.ts`'s own shape: only this
 * module ever sees llama-server's response format, everything else in the
 * app only ever sees `ProviderStreamEvent`.
 *
 * **The image refusal is the reason this module exists as a separate port
 * rather than a thin wrapper.** An Ask can carry a screenshot; Gemini reads
 * it, a text-only local model cannot. Silently dropping the image and
 * answering anyway would produce a confident answer about something the
 * model never looked at — worse than an error, because a person acts on
 * it. So when `request.messages` carries an image, this port checks the
 * *catalog entry's* `accepts` for `request.model` (never a hardcoded model
 * name) and refuses with an `error` event before ever calling
 * llama-server, if that entry does not list `"image"`. Adding a
 * vision-capable local model later is then a catalog data change, not a
 * code change here.
 *
 * Never call this directly from outside `reasoning-provider.ts`'s own
 * `buildLocalPort` — that is the one function `@invisible-assistant/overlay-core/reasoning-session`'s
 * confidential gate is wired to invoke, and only when it has genuinely
 * allowed the call (mirrors `gemini-provider.ts`'s own guard-rail).
 */
export function createLocalProvider(
  baseUrl: string,
  // Test seam only (mirrors `gemini-provider.ts`/`whisper-server-transcription.ts`): no
  // production caller passes a non-default `fetchImpl` today.
  fetchImpl: typeof fetch = fetch,
): ProviderPort {
  return {
    async *sendToProvider(
      request: ProviderRequest,
      signal?: AbortSignal,
    ): AsyncIterable<ProviderStreamEvent> {
      // The raw cause is logged, never shown; the person sees one of
      // `local-errors.ts`' sentences (spec D9).
      const fail = (raw: string, message: string): ProviderStreamEvent => {
        logError("local.chatStream", new Error(raw), {
          model: request.model,
          ...(request.traceId ? { traceId: request.traceId } : {}),
        });
        return { type: "error", message, model: request.model };
      };

      if (requestCarriesImage(request) && !modelAcceptsImage(request.model)) {
        yield { type: "error", message: LOCAL_IMAGE_MESSAGE, model: request.model };
        return;
      }

      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/v1/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            model: request.model,
            stream: true,
            messages: [
              { role: "system", content: request.systemPrompt },
              ...request.messages.map(toOpenAiMessage),
            ],
          }),
          signal,
        });
      } catch (error) {
        if (signal?.aborted) return;
        yield fail(`request failed: ${describeError(error)}`, LOCAL_CONNECTION_LOST_MESSAGE);
        return;
      }

      if (response.status !== 200) {
        // An unread body keeps undici's stream open and later throws
        // ERR_INVALID_STATE as an unhandled rejection far from this call
        // (`whisper-process.ts` hit this once in CI) — release it either way.
        await releaseBody(response);
        yield fail(`llama-server returned ${response.status}`, LOCAL_SERVER_ERROR_MESSAGE);
        return;
      }
      if (!response.body) {
        yield fail("llama-server returned no response body", LOCAL_SERVER_ERROR_MESSAGE);
        return;
      }

      let accumulatedText = "";
      let finishReason: "stop" | "length" = "stop";
      const thinkGuard = createThinkGuard();
      try {
        for await (const event of readSseEvents(response.body)) {
          if (signal?.aborted) return;
          if (event === "[DONE]") break;
          const parsed = parseEvent(event);
          if (!parsed) continue;
          if (parsed.kind === "error") {
            // llama.cpp reports a mid-stream failure (context overflow, a
            // slot error) as a normal 200 whose SSE payload carries a
            // top-level `error` instead of `choices` — surfacing it here is
            // what stops it from silently becoming a `done` with whatever
            // partial text happened to accumulate before the failure.
            yield fail(parsed.message, LOCAL_SERVER_ERROR_MESSAGE);
            return;
          }
          const visible = parsed.delta ? thinkGuard.push(parsed.delta) : "";
          if (visible) {
            accumulatedText += visible;
            yield { type: "text-delta", text: visible };
          }
          if (parsed.finishReason === "length") finishReason = "length";
        }
        const end = thinkGuard.end();
        if (end.unterminated) {
          yield {
            type: "error",
            message: "local-provider: the model's reasoning never ended, so it produced no answer",
          };
          return;
        }
        if (end.text) {
          accumulatedText += end.text;
          yield { type: "text-delta", text: end.text };
        }
      } catch (error) {
        // Once aborted, a rejected read is expected (the connection was torn
        // down on purpose) — the contract is to stop yielding, not to report
        // a failure for a cancellation the caller itself asked for.
        if (signal?.aborted) return;
        yield fail(`stream failed: ${describeError(error)}`, LOCAL_CONNECTION_LOST_MESSAGE);
        return;
      }

      if (signal?.aborted) return;
      // A completion with nothing in it is not an answer (ADR-0034 D3).
      if (accumulatedText.length === 0) {
        yield { type: "error", message: EMPTY_ANSWER_MESSAGE, model: request.model };
        return;
      }
      yield { type: "done", text: accumulatedText, finishReason, model: request.model };
    },
  };
}

const THINK_OPEN = "<think>";
const THINK_CLOSE = "</think>";

/**
 * Drops a leading `<think>…</think>` block from a streamed answer. The server
 * starts with `--reasoning off`, so today's Qwen3.5 tiers never produce one;
 * a future catalog model could put its reasoning inline in `delta.content`,
 * and it would reach the screen unnoticed. Only a block at the very start is
 * dropped (whitespace before it aside), and the whitespace after its closing
 * tag goes with it. An answer that merely begins with `<` passes through. If
 * the stream ends inside the block, `end().unterminated` is true: that is no
 * answer.
 */
function createThinkGuard(): {
  push(delta: string): string;
  end(): { text: string; unterminated: boolean };
} {
  let state: "undecided" | "thinking" | "trimming" | "passthrough" = "undecided";
  let buffer = "";
  return {
    push(delta) {
      if (state === "passthrough") return delta;
      if (state === "trimming") {
        // The whitespace after `</think>` may arrive in a chunk of its own.
        const text = delta.trimStart();
        if (text) state = "passthrough";
        return text;
      }
      buffer += delta;
      if (state === "undecided") {
        const head = buffer.trimStart();
        if (head.startsWith(THINK_OPEN)) {
          state = "thinking";
          buffer = head.slice(THINK_OPEN.length);
        } else if (head.length === 0 || THINK_OPEN.startsWith(head)) {
          return "";
        } else {
          state = "passthrough";
          const text = buffer;
          buffer = "";
          return text;
        }
      }
      const close = buffer.indexOf(THINK_CLOSE);
      if (close === -1) {
        // Keep only a tail that could still become the closing tag.
        buffer = buffer.slice(-(THINK_CLOSE.length - 1));
        return "";
      }
      const text = buffer.slice(close + THINK_CLOSE.length).trimStart();
      state = text ? "passthrough" : "trimming";
      buffer = "";
      return text;
    },
    end() {
      if (state === "thinking") return { text: "", unterminated: true };
      const text = state === "undecided" ? buffer : "";
      buffer = "";
      return { text, unterminated: false };
    },
  };
}

function requestCarriesImage(request: ProviderRequest): boolean {
  return request.messages.some(
    (message) =>
      Array.isArray(message.content) && message.content.some((part) => part.type === "image"),
  );
}

function modelAcceptsImage(modelId: string): boolean {
  const entry = llmCatalogEntry(modelId);
  // An id absent from the catalog is treated the same as a text-only entry:
  // refuse rather than assume an unknown model can be trusted with an image.
  return entry?.accepts.includes("image") ?? false;
}

interface OpenAiTextPart {
  type: "text";
  text: string;
}
interface OpenAiImagePart {
  type: "image_url";
  image_url: { url: string };
}
type OpenAiContentPart = OpenAiTextPart | OpenAiImagePart;

function toOpenAiPart(part: ProviderContentPart): OpenAiContentPart {
  return part.type === "text"
    ? { type: "text", text: part.text }
    : { type: "image_url", image_url: { url: `data:${part.mimeType};base64,${part.base64Data}` } };
}

function toOpenAiMessage(message: ProviderMessage): {
  role: string;
  content: string | OpenAiContentPart[];
} {
  return {
    role: message.role,
    content:
      typeof message.content === "string" ? message.content : message.content.map(toOpenAiPart),
  };
}

type ParsedEvent =
  | { kind: "chunk"; delta: string; finishReason: string | null }
  | { kind: "error"; message: string };

function parseEvent(raw: string): ParsedEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof json !== "object" || json === null) return null;
  const record = json as Record<string, unknown>;

  // llama.cpp's own mid-stream failure shape: `{"error": {"code":500,"message":"…"}}`
  // (or, seen in the wild, a bare string) — no `choices` at all.
  if ("error" in record) {
    return { kind: "error", message: describeStreamError(record.error) };
  }

  const choices = record.choices;
  if (!Array.isArray(choices)) return null;
  const first = choices[0];
  if (typeof first !== "object" || first === null) return null;
  const choice = first as Record<string, unknown>;
  const delta = choice.delta;
  const content =
    typeof delta === "object" &&
    delta !== null &&
    typeof (delta as Record<string, unknown>).content === "string"
      ? ((delta as Record<string, unknown>).content as string)
      : "";
  const finishReason = typeof choice.finish_reason === "string" ? choice.finish_reason : null;
  return { kind: "chunk", delta: content, finishReason };
}

function describeStreamError(error: unknown): string {
  if (typeof error === "string" && error.length > 0) return error;
  if (typeof error === "object" && error !== null) {
    const message = (error as Record<string, unknown>).message;
    if (typeof message === "string" && message.length > 0) return message;
  }
  return "llama-server reported an error mid-stream";
}

/**
 * Parses an SSE byte stream into its `data:` payloads — llama-server's own
 * event framing (each event a `data: <json>\n\n` line — or `\r\n\r\n`,
 * normalized below — terminated by a literal `data: [DONE]`). No library:
 * the framing is this small, and the brief asks not to add a new HTTP
 * client dependency for it. A final event whose trailing blank line never
 * arrives (the connection closed right after it) is still flushed once the
 * stream itself ends, rather than silently dropped.
 */
async function* readSseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let separatorIndex: number;
      while ((separatorIndex = buffer.indexOf("\n\n")) !== -1) {
        const rawEvent = buffer.slice(0, separatorIndex);
        buffer = buffer.slice(separatorIndex + 2);
        yield* dataLinesOf(rawEvent);
      }
    }
    if (buffer.trim().length > 0) yield* dataLinesOf(buffer);
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* already consumed, locked, or torn down — nothing left to release */
    }
  }
}

function* dataLinesOf(rawEvent: string): Generator<string> {
  for (const line of rawEvent.split("\n")) {
    if (line.startsWith("data:")) yield line.slice(5).trim();
  }
}

async function releaseBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    /* already consumed, locked, or torn down — nothing left to release */
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
