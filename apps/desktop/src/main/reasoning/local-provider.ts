import { llmCatalogEntry } from "@shared/models/llm-catalog";
import type {
  ProviderPort,
  ProviderRequest,
  ProviderStreamEvent,
} from "@invisible-assistant/overlay-core/provider-port";
import { createOpenaiChatCompletions } from "@tanstack/ai-openai";
import { EMPTY_ANSWER_MESSAGE } from "../ai/answer-messages";
import { chatFailureKind, runChat } from "../ai/chat-provider";
import { logError } from "../observability/log";
import {
  LOCAL_CONNECTION_LOST_MESSAGE,
  LOCAL_IMAGE_MESSAGE,
  LOCAL_SERVER_ERROR_MESSAGE,
} from "./local-errors";
import { THINK_UNTERMINATED_CODE, thinkGuardMiddleware } from "./think-guard";

/**
 * The concrete local adapter — implements the pure `ProviderPort` over
 * `llama-server`'s OpenAI-compatible `/v1/chat/completions` (ADR-0012),
 * through `@tanstack/ai`'s official chat-completions adapter and the same
 * `runChat` every cloud provider uses. Only this module knows the
 * answer came from llama-server; everything else sees `ProviderStreamEvent`.
 *
 * **The image refusal is the reason this module is more than a one-liner.**
 * An Ask can carry a screenshot; a text-only local model cannot read it.
 * Silently dropping the image and answering anyway would produce a confident
 * answer about something the model never looked at — worse than an error,
 * because a person acts on it. So when `request.messages` carries an image,
 * this port checks the *catalog entry's* `accepts` for `request.model` (never
 * a hardcoded model name) and refuses with an `error` event before ever
 * calling llama-server, if that entry does not list `"image"`. Adding a
 * vision-capable local model later is then a catalog data change, not a code
 * change here.
 *
 * No tools yet: whether every local tier can call `searchProfileNotes` well is
 * measured first.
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
  fetchImpl?: typeof fetch,
): ProviderPort {
  return {
    async *sendToProvider(
      request: ProviderRequest,
      signal?: AbortSignal,
    ): AsyncIterable<ProviderStreamEvent> {
      if (requestCarriesImage(request) && !modelAcceptsImage(request.model)) {
        yield { type: "error", message: LOCAL_IMAGE_MESSAGE, model: request.model };
        return;
      }

      const adapter = createOpenaiChatCompletions(
        // The adapter's model type is OpenAI's catalog; llama-server serves
        // whatever it loaded and only echoes the id back.
        request.model as Parameters<typeof createOpenaiChatCompletions>[0],
        // llama-server takes no key, but the OpenAI client requires one.
        "local",
        {
          baseURL: `${baseUrl}/v1`,
          // A retry against a local process only delays the error the person
          // sees; the server is either up or it is not.
          maxRetries: 0,
          ...(fetchImpl ? { fetch: fetchImpl } : {}),
        },
      );

      yield* runChat(
        adapter,
        request,
        [],
        signal,
        undefined,
        (message, code) => {
          // `empty`/`blocked` come from `runChat` with a product sentence
          // already; only a server or transport failure is raw (spec D9).
          if (chatFailureKind(code)) return undefined;
          logError("local.chatStream", new Error(message), {
            model: request.model,
            code: code ?? null,
            ...(request.traceId ? { traceId: request.traceId } : {}),
          });
          if (code === THINK_UNTERMINATED_CODE) return EMPTY_ANSWER_MESSAGE;
          return isConnectionFailure(message, code)
            ? LOCAL_CONNECTION_LOST_MESSAGE
            : LOCAL_SERVER_ERROR_MESSAGE;
        },
        undefined,
        undefined,
        [thinkGuardMiddleware()],
      );
    },
  };
}

/**
 * Whether a failure means llama-server could not be reached or dropped the
 * connection, as opposed to answering with an error. Matched against the whole
 * message the client itself produces — "Connection error." when nothing
 * answers, "Request timed out." on a timeout, undici's "terminated" or
 * "fetch failed" when the stream is cut — never a word inside it: a server
 * error ("500 slot terminated: …") or llama.cpp's own mid-stream message can
 * contain the same words and is still the server's error. Bun reports a
 * dropped socket with the exact code `ECONNRESET` and a longer message, so
 * that exact code also counts.
 */
function isConnectionFailure(message: string, code?: string): boolean {
  return (
    code === "ECONNRESET" ||
    /^(connection error\.|request timed out\.|terminated|fetch failed)$/i.test(message.trim())
  );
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
