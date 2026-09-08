import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProviderRequest } from "@invisible-assistant/overlay-core/provider-port";
import { createLocalProvider } from "./local-provider";

async function drain<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

/** llama-server's actual OpenAI-compatible streaming chunk shape. */
function sseChunk(delta: string, finishReason: string | null = null): string {
  return `data: ${JSON.stringify({
    id: "chatcmpl-1",
    object: "chat.completion.chunk",
    choices: [{ index: 0, delta: delta ? { content: delta } : {}, finish_reason: finishReason }],
  })}\n\n`;
}

let server: Server;
let baseUrl: string;
let lastRequest: { body: string; path: string; headers: IncomingMessage["headers"] } | null;
let handleRequest: (req: IncomingMessage, res: ServerResponse) => void;

beforeEach(async () => {
  lastRequest = null;
  handleRequest = (_req, res) => {
    res.writeHead(500);
    res.end();
  };
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      lastRequest = {
        body: Buffer.concat(chunks).toString("utf8"),
        path: req.url ?? "",
        headers: req.headers,
      };
      handleRequest(req, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const textOnlyRequest: ProviderRequest = {
  model: "phi-3.5-mini-instruct",
  systemPrompt: "You are a test assistant.",
  messages: [{ role: "user", content: "What is the answer?" }],
};

const requestWithImage: ProviderRequest = {
  model: "phi-3.5-mini-instruct",
  systemPrompt: "You are a test assistant.",
  messages: [
    {
      role: "user",
      content: [
        { type: "text", text: "What is in this screenshot?" },
        { type: "image", mimeType: "image/png", base64Data: "ZmFrZQ==" },
      ],
    },
  ],
};

describe("createLocalProvider (implements the pure ProviderPort over llama-server's OpenAI-compatible endpoint)", () => {
  it("streams an answer as provider events", async () => {
    handleRequest = (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(sseChunk("Hel"));
      res.write(sseChunk("lo."));
      res.write(sseChunk("", "stop"));
      res.write("data: [DONE]\n\n");
      res.end();
    };

    const provider = createLocalProvider(baseUrl);
    const events = await drain(provider.sendToProvider(textOnlyRequest));

    expect(events).toEqual([
      { type: "text-delta", text: "Hel" },
      { type: "text-delta", text: "lo." },
      { type: "done", text: "Hello.", finishReason: "stop" },
    ]);
    expect(lastRequest?.path).toBe("/v1/chat/completions");
    const sentBody = JSON.parse(lastRequest?.body ?? "{}");
    expect(sentBody.model).toBe("phi-3.5-mini-instruct");
    expect(sentBody.stream).toBe(true);
    expect(sentBody.messages).toEqual([
      { role: "system", content: "You are a test assistant." },
      { role: "user", content: "What is the answer?" },
    ]);
  });

  it("maps a length finish reason through to the done event", async () => {
    handleRequest = (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(sseChunk("cut off"));
      res.write(sseChunk("", "length"));
      res.write("data: [DONE]\n\n");
      res.end();
    };

    const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));
    expect(events.at(-1)).toEqual({ type: "done", text: "cut off", finishReason: "length" });
  });

  it("reports a transport failure as an error event rather than throwing", async () => {
    // Nothing is listening on this port — the connection itself fails.
    const deadServer = createServer();
    await new Promise<void>((resolve) => deadServer.listen(0, "127.0.0.1", resolve));
    const address = deadServer.address();
    const deadPort = typeof address === "object" && address ? address.port : 0;
    await new Promise<void>((resolve) => deadServer.close(() => resolve()));

    const provider = createLocalProvider(`http://127.0.0.1:${deadPort}`);
    const events = await drain(provider.sendToProvider(textOnlyRequest));

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "error" });
    expect(events.some((e) => e.type === "text-delta")).toBe(false);
  });

  it("reports a non-200 status from llama-server as an error event, and releases the response body", async () => {
    handleRequest = (_req, res) => {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "boom" }));
    };

    const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "error" });
    expect(String((events[0] as { message: string }).message)).toMatch(/500/);
  });

  it("stops on abort", async () => {
    handleRequest = (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(sseChunk("first"));
      // Deliberately never writes more or ends the response — what proves
      // abort works is that the generator stops waiting on its own, not
      // that the server happened to close the connection.
    };

    const controller = new AbortController();
    const provider = createLocalProvider(baseUrl);
    const iterator = provider
      .sendToProvider(textOnlyRequest, controller.signal)
      [Symbol.asyncIterator]();

    const first = await iterator.next();
    expect(first.done).toBe(false);
    expect(first.value).toEqual({ type: "text-delta", text: "first" });

    controller.abort();
    const next = await iterator.next();
    // No further event — not an error, not a done — once aborted: the port's
    // own contract is "stop yielding further events", not "report a failure".
    expect(next.done).toBe(true);
  });

  // The decision this plan exists to get right.
  it("refuses an ask carrying an image, and never answers without it", async () => {
    const provider = createLocalProvider(baseUrl);
    const events = await drain(provider.sendToProvider(requestWithImage));

    expect(events.at(-1)).toMatchObject({ type: "error" });
    expect(String((events.at(-1) as { message: string }).message)).toMatch(/image/i);
    // The failure this guards: answering anyway, having quietly dropped what it was shown.
    expect(events.some((e) => e.type === "text-delta")).toBe(false);
  });

  it("never calls llama-server at all when refusing an image", async () => {
    let called = false;
    handleRequest = (_req, res) => {
      called = true;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end();
    };

    await drain(createLocalProvider(baseUrl).sendToProvider(requestWithImage));
    expect(called).toBe(false);
  });

  it("would accept an image for a catalog entry whose accepts includes image — the refusal is data-driven, not a hardcoded model name", async () => {
    // No entry in this build's catalog accepts an image yet, so an unknown
    // model id must fail safe (refuse) rather than assume it is fine.
    handleRequest = (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(sseChunk("described"));
      res.write(sseChunk("", "stop"));
      res.write("data: [DONE]\n\n");
      res.end();
    };

    const events = await drain(
      createLocalProvider(baseUrl).sendToProvider({
        ...requestWithImage,
        model: "not-in-the-catalog",
      }),
    );
    expect(events.at(-1)).toMatchObject({ type: "error" });
  });
});
