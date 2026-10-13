import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ModelEntry } from "../../shared/models/catalog";
import { downloadModel, type DownloadModelOptions } from "./model-download";

// Stands in for the real model bytes (real weights are 1.6 GB — never
// downloaded in a test). `entry.bytes`/`entry.sha256` are computed from this
// buffer so the catalog contract stays real even though the payload is tiny.
const body = Buffer.from("a".repeat(64), "utf8");
// Same length as `body`, one byte different — a genuine corruption, not a
// size mismatch, which would trivially fail the hash for the wrong reason.
const corrupted = Buffer.concat([Buffer.from("Z"), body.subarray(1)]);

// A verified entry — `downloadModel` is engine-agnostic (the LLM catalog uses
// it too), so the fixture only needs the verified half of the union.
const entry: Extract<ModelEntry, { verified: true }> = {
  id: "test-model",
  file: "ggml-test-model.bin",
  verified: true,
  bytes: body.length,
  sha256: createHash("sha256").update(body).digest("hex"),
  languages: ["en"],
  runtime: "v1.9.2",
  license: "MIT",
  accepts: ["text"],
};

let server: Server;
let baseUrl: string;
let dir: string;
let rangeHeaders: string[];
let servedBytes: number;
let ignoreRange: boolean;
let stallAfterBytes: number | null;
let responseBody: Buffer;

beforeEach(async () => {
  rangeHeaders = [];
  servedBytes = 0;
  ignoreRange = false;
  stallAfterBytes = null;
  responseBody = body;
  dir = mkdtempSync(join(tmpdir(), "model-download-"));

  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const range = req.headers.range;
    let start = 0;
    if (typeof range === "string") {
      rangeHeaders.push(range);
      const match = /^bytes=(\d+)-$/.exec(range);
      start = match ? Number(match[1]) : 0;
    }
    const serveRange = typeof range === "string" && !ignoreRange;
    const toSend = serveRange ? responseBody.subarray(start) : responseBody;
    res.writeHead(serveRange ? 206 : 200, {
      "content-length": String(toSend.length),
      ...(serveRange
        ? { "content-range": `bytes ${start}-${responseBody.length - 1}/${responseBody.length}` }
        : {}),
    });
    if (stallAfterBytes !== null) {
      res.write(toSend.subarray(0, stallAfterBytes));
      servedBytes += stallAfterBytes;
      // Never end the response: simulates a connection that hangs until the
      // client aborts, rather than one that finishes or errors.
      return;
    }
    res.end(toSend);
    servedBytes += toSend.length;
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(dir, { recursive: true, force: true });
});

function opts(
  overrides: Partial<
    Pick<DownloadModelOptions, "signal" | "onProgress" | "fetchImpl" | "stallTimeoutMs">
  > & {
    body?: Buffer;
    stallAfter?: number;
  } = {},
): DownloadModelOptions {
  if (overrides.body) responseBody = overrides.body;
  if (overrides.stallAfter !== undefined) stallAfterBytes = overrides.stallAfter;
  return {
    entry,
    directory: dir,
    // The mock server always answers on `baseUrl` regardless of this value
    // (see `fetchImpl` below) — a placeholder that still exercises the real
    // `DownloadModelOptions.url` field.
    url: "https://example.invalid/ggml-test-model.bin",
    signal: overrides.signal ?? new AbortController().signal,
    stallTimeoutMs: overrides.stallTimeoutMs,
    onProgress: overrides.onProgress ?? (() => {}),
    // Ignores the catalog URL entirely and always hits the local mock
    // server — the download function must never be pointed at Hugging Face
    // in a test.
    fetchImpl:
      overrides.fetchImpl ??
      (((_url: unknown, init?: RequestInit) => fetch(baseUrl, init)) as typeof fetch),
  };
}

describe("downloadModel", () => {
  it("downloads, verifies and renames into place", async () => {
    const outcome = await downloadModel(opts());
    expect(outcome).toEqual({ status: "done", path: join(dir, entry.file) });
    expect(
      createHash("sha256")
        .update(readFileSync(join(dir, entry.file)))
        .digest("hex"),
    ).toBe(entry.sha256);
    expect(existsSync(join(dir, `${entry.file}.partial`))).toBe(false);
  });

  it("resumes from the byte it reached rather than starting over", async () => {
    writeFileSync(join(dir, `${entry.file}.partial`), body.subarray(0, 10));
    const outcome = await downloadModel(opts());
    // The server saw exactly one range request, for exactly the missing
    // suffix — not a client that sends the header and then rewrites the
    // file from zero anyway.
    expect(rangeHeaders).toEqual(["bytes=10-"]);
    expect(servedBytes).toBe(body.length - 10);
    expect(outcome).toEqual({ status: "done", path: join(dir, entry.file) });
    expect(
      createHash("sha256")
        .update(readFileSync(join(dir, entry.file)))
        .digest("hex"),
    ).toBe(entry.sha256);
  });

  it("truncates and restarts when the server ignores the range and answers 200 with the whole body", async () => {
    writeFileSync(join(dir, `${entry.file}.partial`), body.subarray(0, 10));
    ignoreRange = true;
    const outcome = await downloadModel(opts());
    expect(rangeHeaders).toEqual(["bytes=10-"]); // the client still asked for a range
    expect(outcome).toEqual({ status: "done", path: join(dir, entry.file) });
    const finalBytes = readFileSync(join(dir, entry.file));
    expect(finalBytes.length).toBe(body.length); // not doubled onto the stale partial
    expect(createHash("sha256").update(finalBytes).digest("hex")).toBe(entry.sha256);
  });

  it("rejects a corrupted body and leaves nothing at the real path", async () => {
    const outcome = await downloadModel(opts({ body: corrupted }));
    expect(outcome.status).toBe("checksum-failed");
    if (outcome.status === "checksum-failed") {
      expect(outcome.expected).toBe(entry.sha256);
      expect(outcome.actual).not.toBe(entry.sha256);
    }
    expect(existsSync(join(dir, entry.file))).toBe(false);
    expect(existsSync(join(dir, `${entry.file}.partial`))).toBe(false);
  });

  it("keeps the partial when cancelled, so cancelling is not discarding", async () => {
    const controller = new AbortController();
    const promise = downloadModel(opts({ signal: controller.signal, stallAfter: 16 }));
    // Give the mock server's stalled bytes time to actually reach the
    // client and be written before we cancel — an abort fired in the same
    // tick would race the connection and prove nothing about the partial.
    await new Promise((resolve) => setTimeout(resolve, 30));
    controller.abort();
    const outcome = await promise;
    expect(outcome.status).toBe("cancelled");
    expect(existsSync(join(dir, `${entry.file}.partial`))).toBe(true);
    // Never renamed into place, and never deleted — cancelling costs nothing.
    expect(existsSync(join(dir, entry.file))).toBe(false);
  });

  it("reports progress as a fraction of the whole file, including bytes already on disk", async () => {
    writeFileSync(join(dir, `${entry.file}.partial`), body.subarray(0, 10));
    const seen: Array<{ receivedBytes: number; totalBytes: number }> = [];
    await downloadModel(
      opts({
        onProgress: (p) => seen.push({ receivedBytes: p.receivedBytes, totalBytes: p.totalBytes }),
      }),
    );
    expect(seen[0]).toEqual({ receivedBytes: 10, totalBytes: body.length });
    expect(seen[seen.length - 1]).toEqual({ receivedBytes: body.length, totalBytes: body.length });
  });

  /**
   * The likeliest real failure of all: 1.6 GB over a real network, and the
   * connection goes away. It was the one path in this function with no test.
   * A transport error is not a checksum failure and not a cancellation — it
   * must come back as `failed` with something to read, and it must not touch
   * a partial the person can still resume from.
   */
  it("reports a transport error as a failure, keeping any partial to resume from", async () => {
    writeFileSync(join(dir, `${entry.file}.partial`), body.subarray(0, 10));
    const outcome = await downloadModel(
      opts({
        fetchImpl: (() =>
          Promise.reject(new Error("connect ECONNREFUSED"))) as unknown as typeof fetch,
      }),
    );

    expect(outcome.status).toBe("failed");
    expect(outcome).toHaveProperty("message", expect.stringContaining("ECONNREFUSED"));
    expect(existsSync(join(dir, entry.file))).toBe(false);
    expect(existsSync(join(dir, `${entry.file}.partial`))).toBe(true);
  });

  /**
   * A connection that stays open but stops sending — Wi-Fi dropping without a
   * reset — never errors on its own. Without a watchdog the download waits
   * forever at the same percentage, and only a manual cancel frees it.
   */
  it("fails a transfer that stops sending, keeping the partial to resume from", async () => {
    const outcome = await downloadModel(opts({ stallAfter: 16, stallTimeoutMs: 100 }));

    expect(outcome.status).toBe("failed");
    expect(outcome).toHaveProperty("message", expect.stringContaining("stalled"));
    expect(existsSync(join(dir, entry.file))).toBe(false);
    expect(readFileSync(join(dir, `${entry.file}.partial`)).length).toBe(16);
  });

  /**
   * The app quit between the last write and the rename (or while hashing):
   * the `.partial` already holds every byte, and asking for `bytes=<size>-`
   * only earns a `416` — which used to fail every retry for ever.
   */
  it("hashes a full-size partial without a request and renames it into place", async () => {
    writeFileSync(join(dir, `${entry.file}.partial`), body);
    const outcome = await downloadModel(opts());
    expect(rangeHeaders).toEqual([]);
    expect(servedBytes).toBe(0);
    expect(outcome).toEqual({ status: "done", path: join(dir, entry.file) });
    expect(existsSync(join(dir, `${entry.file}.partial`))).toBe(false);
  });

  it("restarts from zero when a full-size partial does not hash", async () => {
    writeFileSync(join(dir, `${entry.file}.partial`), corrupted);
    const outcome = await downloadModel(opts());
    expect(outcome).toEqual({ status: "done", path: join(dir, entry.file) });
    expect(readFileSync(join(dir, entry.file)).equals(body)).toBe(true);
  });

  it("treats a 416 as 'nothing left to fetch': hashes, and restarts from zero on a mismatch", async () => {
    writeFileSync(join(dir, `${entry.file}.partial`), body.subarray(0, 10));
    const requests: Array<string | null> = [];
    const outcome = await downloadModel(
      opts({
        fetchImpl: (async (_url: unknown, init?: RequestInit) => {
          const range = (init?.headers as Record<string, string> | undefined)?.Range ?? null;
          requests.push(range);
          if (range) return new Response(null, { status: 416 });
          return fetch(baseUrl, init);
        }) as typeof fetch,
      }),
    );
    expect(requests).toEqual(["bytes=10-", null]);
    expect(outcome).toEqual({ status: "done", path: join(dir, entry.file) });
    expect(readFileSync(join(dir, entry.file)).equals(body)).toBe(true);
  });

  it("deletes a partial larger than the file and starts over", async () => {
    writeFileSync(join(dir, `${entry.file}.partial`), Buffer.concat([body, body]));
    const outcome = await downloadModel(opts());
    expect(rangeHeaders).toEqual([]);
    expect(outcome).toEqual({ status: "done", path: join(dir, entry.file) });
    expect(readFileSync(join(dir, entry.file)).equals(body)).toBe(true);
  });

  it("does not time out a transfer that keeps sending", async () => {
    const outcome = await downloadModel(opts({ stallTimeoutMs: 1_000 }));
    expect(outcome).toEqual({ status: "done", path: join(dir, entry.file) });
  });
});
