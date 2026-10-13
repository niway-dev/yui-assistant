/**
 * `runChat` and `coalesceModels` are what every `@tanstack/ai`-backed provider
 * shares; these tests drive `runChat` through the real `chat()` engine with
 * our own `GeminiTextAdapter` and only the SDK client faked.
 */

import type {
  ProviderRequest,
  ProviderStreamEvent,
} from "@invisible-assistant/overlay-core/provider-port";
import { describe, expect, it } from "vitest";
import { runChat } from "./chat-provider";
import { GeminiTextAdapter } from "./gemini-text-adapter";
import type { GeminiSdkClient, GeminiStreamChunk } from "./gemini-sdk-types";

const REQUEST: ProviderRequest = {
  model: "gemini-3.5-flash",
  systemPrompt: "instructions",
  messages: [{ role: "user", content: "How do you fetch in React?" }],
};

function adapterFor(respond: () => AsyncIterable<GeminiStreamChunk>): GeminiTextAdapter {
  const client: GeminiSdkClient = { models: { generateContentStream: async () => respond() } };
  return new GeminiTextAdapter({ client }, REQUEST.model);
}

async function collect(stream: AsyncIterable<ProviderStreamEvent>): Promise<ProviderStreamEvent[]> {
  const events: ProviderStreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe("runChat", () => {
  it("ends without a terminal when its signal aborts mid-answer (ADR-0034 D2)", async () => {
    const controller = new AbortController();
    const adapter = adapterFor(() =>
      (async function* (): AsyncGenerator<GeminiStreamChunk> {
        yield { candidates: [{ content: { parts: [{ text: "Use useEffect " }] } }] };
        controller.abort();
        // A stream that then just ends, as an aborted fetch body can.
      })(),
    );

    const events = await collect(runChat(adapter, REQUEST, [], controller.signal));

    expect(events).toEqual([{ type: "text-delta", text: "Use useEffect " }]);
  });

  it("still yields done for a run that finished normally", async () => {
    const adapter = adapterFor(() =>
      (async function* (): AsyncGenerator<GeminiStreamChunk> {
        yield { candidates: [{ content: { parts: [{ text: "Done." }] }, finishReason: "STOP" }] };
      })(),
    );

    const events = await collect(runChat(adapter, REQUEST, [], new AbortController().signal));

    expect(events.at(-1)).toMatchObject({ type: "done", text: "Done.", finishReason: "stop" });
  });
});
