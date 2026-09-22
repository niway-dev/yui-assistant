import { createServer, type Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";
import { TRANSCRIPTION_LANGUAGE } from "@shared/types";
import { createWhisperServerTranscription } from "./whisper-server-transcription";

let server: Server;
let baseUrl: string;
let lastBody = "";
let nextResponse: unknown = null;
let nextStatus = 200;

beforeEach(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      lastBody = Buffer.concat(chunks).toString("latin1");
      res.writeHead(nextStatus, { "content-type": "application/json" });
      res.end(typeof nextResponse === "string" ? nextResponse : JSON.stringify(nextResponse));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  nextStatus = 200;
});
afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

const wav = encodeWav16(new Uint8Array([0, 0, 1, 0]), 16000);

describe("createWhisperServerTranscription", () => {
  it("posts multipart with file, verbose_json, temperature 0 and the locked English language, and maps no_speech_prob", async () => {
    nextResponse = {
      text: " Hello there. ",
      language: "en",
      segments: [{ id: 0, text: " Hello there.", no_speech_prob: 0.12 }],
    };
    const port = createWhisperServerTranscription(baseUrl);
    const result = await port.transcribe(wav);
    expect(lastBody).toContain('name="file"; filename="segment.wav"');
    expect(lastBody).toContain('name="response_format"\r\n\r\nverbose_json');
    expect(lastBody).toContain('name="temperature"\r\n\r\n0');
    expect(lastBody).toContain(`name="language"\r\n\r\n${TRANSCRIPTION_LANGUAGE}`);
    expect(lastBody).toContain("RIFF");
    expect(result).toEqual({
      text: "Hello there.",
      language: "en",
      segments: [{ text: "Hello there.", noSpeechProb: 0.12 }],
    });
  });

  it("tolerates a response without segments by wrapping the text as one segment without noSpeechProb", async () => {
    nextResponse = { text: "just text" };
    const result = await createWhisperServerTranscription(baseUrl).transcribe(wav);
    expect(result.segments).toEqual([{ text: "just text", noSpeechProb: undefined }]);
  });

  it("rejects on a non-200 status and on malformed JSON", async () => {
    nextStatus = 500;
    nextResponse = { error: "boom" };
    await expect(createWhisperServerTranscription(baseUrl).transcribe(wav)).rejects.toThrow(/500/);
    nextStatus = 200;
    nextResponse = "not json";
    await expect(createWhisperServerTranscription(baseUrl).transcribe(wav)).rejects.toThrow(/JSON/);
  });

  // Regression (CI, 2026-09-07): the error path threw on the status without
  // touching the body, leaving undici holding an open stream that raised
  // `ERR_INVALID_STATE` at socket teardown, outside any test.
  it("releases the response body when it rejects on a non-200 status", async () => {
    let released = false;
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"error":"boom"}'));
        },
        cancel() {
          released = true;
        },
      }),
      { status: 500 },
    );
    const fetchImpl = (async () => response) as unknown as typeof fetch;
    await expect(
      createWhisperServerTranscription(baseUrl, fetchImpl).transcribe(wav),
    ).rejects.toThrow(/500/);
    expect(released).toBe(true);
  });

  /*
   * Regression (CI, 2026-09-09): this used to drive the real `fetch` against
   * the local server. An already-aborted signal makes fetch reject without
   * anyone ever reading the response body, so undici was left holding a
   * half-open stream on a pooled socket; when `afterEach` closed the server,
   * the socket delivered into a stream abort had already closed and raised
   * `ERR_INVALID_STATE` as an unhandled rejection, failing the run from
   * outside any test. The same shape as the non-200 leak fixed on 2026-09-07,
   * one path over.
   *
   * What this file owns is that the signal is *forwarded* to fetch and the
   * rejection propagates. Whether an aborted signal actually aborts is
   * undici's contract, tested by undici, and driving a real socket to
   * re-check it is what created the leak.
   */
  it("forwards the abort signal to fetch and propagates its rejection", async () => {
    const controller = new AbortController();
    controller.abort();
    let seenSignal: AbortSignal | null | undefined;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      seenSignal = init?.signal;
      if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;

    await expect(
      createWhisperServerTranscription(baseUrl, fetchImpl).transcribe(wav, controller.signal),
    ).rejects.toThrow();
    expect(seenSignal).toBe(controller.signal);
  });
});
