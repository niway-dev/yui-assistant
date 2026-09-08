import { llmCatalogEntry } from "@shared/models/llm-catalog";
import type {
  ProviderContentPart,
  ProviderMessage,
  ProviderPort,
  ProviderRequest,
  ProviderStreamEvent,
} from "@invisible-assistant/overlay-core/provider-port";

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
 */
export function createLocalProvider(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): ProviderPort {
  return {
    async *sendToProvider(
      request: ProviderRequest,
      signal?: AbortSignal,
    ): AsyncIterable<ProviderStreamEvent> {
      if (requestCarriesImage(request) && !modelAcceptsImage(request.model)) {
        yield {
          type: "error",
          message:
            `${request.model} is a local, text-only model and cannot analyse images. ` +
            "Switch this profile to a cloud provider to ask about a screenshot.",
        };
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
        yield { type: "error", message: `local-provider: request failed: ${describeError(error)}` };
        return;
      }

      if (response.status !== 200 || !response.body) {
        // An unread body keeps undici's stream open and later throws
        // ERR_INVALID_STATE as an unhandled rejection far from this call
        // (`whisper-process.ts` hit this once in CI) — release it either way.
        await releaseBody(response);
        yield {
          type: "error",
          message: `local-provider: llama-server returned ${response.status}`,
        };
        return;
      }

      let accumulatedText = "";
      let finishReason: "stop" | "length" = "stop";
      try {
        for await (const event of readSseEvents(response.body)) {
          if (signal?.aborted) return;
          if (event === "[DONE]") break;
          const choice = parseChunk(event);
          if (!choice) continue;
          const delta = choice.delta;
          if (delta) {
            accumulatedText += delta;
            yield { type: "text-delta", text: delta };
          }
          if (choice.finishReason === "length") finishReason = "length";
        }
      } catch (error) {
        // Once aborted, a rejected read is expected (the connection was torn
        // down on purpose) — the contract is to stop yielding, not to report
        // a failure for a cancellation the caller itself asked for.
        if (signal?.aborted) return;
        yield { type: "error", message: `local-provider: stream failed: ${describeError(error)}` };
        return;
      }

      if (signal?.aborted) return;
      yield { type: "done", text: accumulatedText, finishReason };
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

interface ParsedChunk {
  delta: string;
  finishReason: string | null;
}

function parseChunk(raw: string): ParsedChunk | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof json !== "object" || json === null) return null;
  const choices = (json as Record<string, unknown>).choices;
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
  return { delta: content, finishReason };
}

/**
 * Parses an SSE byte stream into its `data:` payloads — llama-server's own
 * event framing (each event a `data: <json>\n\n` line, terminated by a
 * literal `data: [DONE]`). No library: the framing is this small, and the
 * brief asks not to add a new HTTP client dependency for it.
 */
async function* readSseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let separatorIndex: number;
      while ((separatorIndex = buffer.indexOf("\n\n")) !== -1) {
        const rawEvent = buffer.slice(0, separatorIndex);
        buffer = buffer.slice(separatorIndex + 2);
        for (const line of rawEvent.split("\n")) {
          if (line.startsWith("data:")) yield line.slice(5).trim();
        }
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* already consumed, locked, or torn down — nothing left to release */
    }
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
