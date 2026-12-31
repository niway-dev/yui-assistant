import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderRequest } from "@invisible-assistant/overlay-core/provider-port";
import type { LogRecord } from "@shared/types/log";
import { clearSinks, registerSink } from "../observability/log";
import { LOCAL_CONNECTION_LOST_MESSAGE, LOCAL_SERVER_ERROR_MESSAGE } from "./local-errors";
import { createLocalProvider } from "./local-provider";

let logged: LogRecord[] = [];
function errorRecords(): LogRecord[] {
  return logged.filter((record) => record.level === "error");
}
beforeEach(() => {
  logged = [];
  registerSink({ name: "local-provider-test", write: (record) => logged.push(record) });
});
afterEach(() => clearSinks());

// A fixture catalog entry that DOES accept an image, layered over the real
// catalog (every other id resolves through the actual llm-catalog.json).
// This is what proves "adding a vision entry later is a data change, not a
// code change" — without it, every test here could pass against a port
// that refuses every image unconditionally, catalog unconsulted.
const VISION_MODEL_ID = "vision-capable-test-model";
vi.mock("@shared/models/llm-catalog", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/models/llm-catalog")>();
  return {
    ...actual,
    llmCatalogEntry: (id: string) =>
      id === "vision-capable-test-model"
        ? {
            id,
            file: "vision-model.gguf",
            languages: ["en"],
            runtime: "b10865",
            license: "MIT",
            accepts: ["text", "image"],
            verified: false,
          }
        : actual.llmCatalogEntry(id),
  };
});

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
      { type: "done", text: "Hello.", finishReason: "stop", model: "phi-3.5-mini-instruct" },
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

  describe("inline reasoning guard (spec 2026-10-13, D12)", () => {
    function serve(...deltas: string[]): void {
      handleRequest = (_req, res) => {
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (const delta of deltas) res.write(sseChunk(delta));
        res.write(sseChunk("", "stop"));
        res.write("data: [DONE]\n\n");
        res.end();
      };
    }

    it("drops a leading <think> block, even when the tags are split across chunks", async () => {
      serve("<thi", "nk>Weigh the options.</th", "ink>\n\nUse ", "useEffect.");

      const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));

      const visible = events.flatMap((e) => (e.type === "text-delta" ? [e.text] : []));
      expect(visible.join("")).toBe("Use useEffect.");
      expect(events.at(-1)).toEqual({
        type: "done",
        text: "Use useEffect.",
        finishReason: "stop",
        model: "phi-3.5-mini-instruct",
      });
    });

    it("drops the blank lines after </think> even when they arrive in a chunk of their own", async () => {
      serve("<think>x</think>", "\n\n", "Answer.");

      const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));

      expect(events.at(-1)).toEqual({
        type: "done",
        text: "Answer.",
        finishReason: "stop",
        model: "phi-3.5-mini-instruct",
      });
    });

    it("reports an unterminated <think> block as an error and never answers with it", async () => {
      serve("<think>Still reasoning and the model ran out of room");

      const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));

      expect(events.map((e) => e.type)).toEqual(["error"]);
    });

    it("leaves an answer that merely starts with a tag-like character untouched", async () => {
      serve("<b>bold</b>", " and <thing>");

      const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));

      expect(events.at(-1)).toEqual({
        type: "done",
        text: "<b>bold</b> and <thing>",
        finishReason: "stop",
        model: "phi-3.5-mini-instruct",
      });
    });

    it("flushes a short answer that is only a prefix of the tag when the stream ends", async () => {
      serve("<thi");

      const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));

      expect(events).toEqual([
        { type: "text-delta", text: "<thi" },
        { type: "done", text: "<thi", finishReason: "stop", model: "phi-3.5-mini-instruct" },
      ]);
    });
  });

  it("reports the token usage llama-server sends with its last chunk (ADR-0041)", async () => {
    handleRequest = (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(sseChunk("ok"));
      res.write(sseChunk("", "stop"));
      res.write(
        `data: ${JSON.stringify({
          id: "chatcmpl-1",
          object: "chat.completion.chunk",
          choices: [],
          usage: { prompt_tokens: 37, completion_tokens: 2, total_tokens: 39 },
        })}\n\n`,
      );
      res.write("data: [DONE]\n\n");
      res.end();
    };

    const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));

    expect(events.at(-1)).toMatchObject({
      type: "done",
      text: "ok",
      usage: { inputTokens: 37, outputTokens: 2, totalTokens: 39 },
    });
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
    expect(events.at(-1)).toEqual({
      type: "done",
      text: "cut off",
      finishReason: "length",
      model: "phi-3.5-mini-instruct",
    });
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

    expect(events).toEqual([
      { type: "error", message: LOCAL_CONNECTION_LOST_MESSAGE, model: "phi-3.5-mini-instruct" },
    ]);
  });

  it("reports a non-200 status from llama-server as an error event", async () => {
    handleRequest = (_req, res) => {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "boom" }));
    };

    const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "error" });
    expect(events[0]).toEqual({
      type: "error",
      message: LOCAL_SERVER_ERROR_MESSAGE,
      model: "phi-3.5-mini-instruct",
    });
    expect(errorRecords().some((record) => record.err?.message?.includes("500"))).toBe(true);
  });

  it("keeps a server error whose text mentions the network a server error, not a lost connection", async () => {
    handleRequest = (_req, res) => {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "slot terminated: network buffer full" } }));
    };

    const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));

    expect(events).toEqual([
      { type: "error", message: LOCAL_SERVER_ERROR_MESSAGE, model: "phi-3.5-mini-instruct" },
    ]);
  });

  it("reports a connection dropped mid-answer as a lost connection", async () => {
    handleRequest = (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(sseChunk("half an"));
      setTimeout(() => res.socket?.destroy(), 20);
    };

    const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));

    expect(events.at(-1)).toEqual({
      type: "error",
      message: LOCAL_CONNECTION_LOST_MESSAGE,
      model: "phi-3.5-mini-instruct",
    });
    expect(events.some((e) => e.type === "done")).toBe(false);
  });

  // Regression (review, 2026-09-08): the previous test's name claimed this
  // but nothing asserted it — deleting the release call kept it green.
  it("releases the response body when llama-server returns a non-200 status", async () => {
    // The OpenAI client reads an error body to its end for the message rather
    // than cancelling it, so "released" means drained, not left open.
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"error":"boom"}'));
          controller.close();
        },
      }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
    const fetchImpl = (async () => response) as unknown as typeof fetch;

    const events = await drain(
      createLocalProvider(baseUrl, fetchImpl).sendToProvider(textOnlyRequest),
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "error" });
    expect(response.bodyUsed).toBe(true);
  });

  it("surfaces an in-stream llama.cpp error as an error event, rather than answering with the partial text", async () => {
    // llama.cpp's own mid-stream failure shape: a 200 whose SSE payload
    // carries a top-level "error" instead of "choices" (context overflow, a
    // slot error, ...) — no [DONE] follows in this case.
    handleRequest = (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(sseChunk("partial answer"));
      res.write(
        `data: ${JSON.stringify({ error: { code: 500, message: "context overflow" } })}\n\n`,
      );
      res.end();
    };

    const events = await drain(createLocalProvider(baseUrl).sendToProvider(textOnlyRequest));

    expect(events).toEqual([
      { type: "text-delta", text: "partial answer" },
      { type: "error", message: LOCAL_SERVER_ERROR_MESSAGE, model: "phi-3.5-mini-instruct" },
    ]);
    // The raw cause is logged, never shown (spec D9).
    expect(errorRecords().some((record) => record.err?.message?.includes("context overflow"))).toBe(
      true,
    );
    // The failure this guards: a wrong-but-confident answer after something
    // went wrong mid-stream that the user never sees.
    expect(events.some((e) => e.type === "done")).toBe(false);
  });

  it("handles CRLF-framed events and flushes a trailing chunk that never got its own blank-line terminator", async () => {
    const fetchImpl = (async () => {
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                choices: [{ index: 0, delta: { content: "CRLF" }, finish_reason: null }],
              })}\r\n\r\n`,
            ),
          );
          // No trailing blank line — the stream ends right after this chunk.
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}`,
            ),
          );
          controller.close();
        },
      });
      return new Response(body, { status: 200 });
    }) as unknown as typeof fetch;

    const events = await drain(
      createLocalProvider(baseUrl, fetchImpl).sendToProvider(textOnlyRequest),
    );
    expect(events).toEqual([
      { type: "text-delta", text: "CRLF" },
      { type: "done", text: "CRLF", finishReason: "stop", model: "phi-3.5-mini-instruct" },
    ]);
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

  it("refuses an image for a model id absent from the catalog, rather than assuming it is safe", async () => {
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

  // The other half of the promise: a catalog entry that DOES accept an
  // image must get it through, unrefused, serialized into the request.
  it("passes an image through to the request when the catalog entry's accepts includes image", async () => {
    handleRequest = (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(sseChunk("described"));
      res.write(sseChunk("", "stop"));
      res.write("data: [DONE]\n\n");
      res.end();
    };

    const events = await drain(
      createLocalProvider(baseUrl).sendToProvider({ ...requestWithImage, model: VISION_MODEL_ID }),
    );

    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events).toContainEqual({ type: "text-delta", text: "described" });
    const sentBody = JSON.parse(lastRequest?.body ?? "{}");
    expect(sentBody.messages[1]).toMatchObject({
      role: "user",
      content: [
        { type: "text", text: "What is in this screenshot?" },
        { type: "image_url", image_url: { url: "data:image/png;base64,ZmFrZQ==" } },
      ],
    });
  });
});
