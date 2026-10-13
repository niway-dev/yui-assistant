import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ParakeetCatalog } from "../../shared/models/parakeet-catalog";
import type { DownloadProgress } from "./model-download";
import {
  downloadParakeetModel,
  parakeetStagedBytes,
  parakeetStagingDirectory,
} from "./parakeet-download";

// Tiny stand-ins for the real 670 MB checkpoint. Sizes and digests are
// computed from these bodies so the catalog contract stays real.
const bodies: Record<string, Buffer> = {
  "encoder.int8.onnx": Buffer.from("e".repeat(40)),
  "decoder.int8.onnx": Buffer.from("d".repeat(20)),
  "joiner.int8.onnx": Buffer.from("j".repeat(10)),
  "tokens.txt": Buffer.from("t".repeat(5)),
};

const catalog: ParakeetCatalog = {
  id: "parakeet-test",
  directory: "parakeet-test",
  source: { repository: "example/parakeet", revision: "0".repeat(40) },
  license: "CC-BY-4.0",
  files: Object.entries(bodies).map(([file, body]) => ({
    file,
    bytes: body.length,
    sha256: createHash("sha256").update(body).digest("hex"),
  })),
};
const TOTAL = 75;

let root: string;
let modelDirectory: string;
let requested: string[];
let corruptFile: string | null;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "parakeet-download-"));
  modelDirectory = join(root, "models", "parakeet", catalog.directory);
  requested = [];
  corruptFile = null;
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Serves each file by the last path segment of its URL, ignoring ranges. */
const fetchImpl = (async (url: string | URL) => {
  const file = String(url).split("/").pop()!;
  requested.push(file);
  const body = bodies[file]!;
  const sent = file === corruptFile ? Buffer.concat([Buffer.from("X"), body.subarray(1)]) : body;
  return new Response(new Uint8Array(sent), { status: 200 });
}) as typeof fetch;

function run(signal = new AbortController().signal, progress: DownloadProgress[] = []) {
  return downloadParakeetModel({
    catalog,
    modelDirectory,
    signal,
    onProgress: (p) => progress.push(p),
    fetchImpl,
  });
}

describe("downloadParakeetModel", () => {
  it("installs every file into the model directory and leaves no staging behind", async () => {
    const progress: DownloadProgress[] = [];
    const outcome = await run(undefined, progress);

    expect(outcome).toEqual({ status: "done", path: modelDirectory });
    for (const [file, body] of Object.entries(bodies)) {
      expect(readFileSync(join(modelDirectory, file))).toEqual(body);
    }
    expect(existsSync(parakeetStagingDirectory(modelDirectory))).toBe(false);
    // One bar for the whole checkpoint, not four bars that each restart at zero.
    expect(progress.every((p) => p.modelId === catalog.id && p.totalBytes === TOTAL)).toBe(true);
    const received = progress.map((p) => p.receivedBytes);
    expect(received).toEqual([...received].sort((a, b) => a - b));
    expect(received.at(-1)).toBe(TOTAL);
  });

  it("installs nothing when one file fails its checksum", async () => {
    corruptFile = "joiner.int8.onnx";
    const outcome = await run();

    expect(outcome.status).toBe("checksum-failed");
    // The directory the engine reads must never hold a partial checkpoint.
    expect(existsSync(modelDirectory)).toBe(false);
  });

  it("fetches only the files still missing when retried", async () => {
    corruptFile = "joiner.int8.onnx";
    await run();
    corruptFile = null;
    requested = [];

    const outcome = await run();

    expect(outcome.status).toBe("done");
    expect(requested).toEqual(["joiner.int8.onnx", "tokens.txt"]);
  });

  it("counts verified files already staged toward what is left to download", async () => {
    corruptFile = "joiner.int8.onnx";
    await run();

    expect(parakeetStagedBytes(catalog, modelDirectory)).toBe(60);
  });

  it("counts the bytes of an in-progress .partial too, as its contract says", async () => {
    corruptFile = "joiner.int8.onnx";
    await run();
    const staging = parakeetStagingDirectory(modelDirectory);
    writeFileSync(join(staging, "joiner.int8.onnx.partial"), Buffer.from("j".repeat(4)));

    expect(parakeetStagedBytes(catalog, modelDirectory)).toBe(64);
  });

  it("reports a cancel and installs nothing", async () => {
    const controller = new AbortController();
    controller.abort();
    const aborting = (async (_url: string | URL, init?: RequestInit) => {
      if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
      return new Response("", { status: 200 });
    }) as typeof fetch;

    const outcome = await downloadParakeetModel({
      catalog,
      modelDirectory,
      signal: controller.signal,
      onProgress: () => {},
      fetchImpl: aborting,
    });

    expect(outcome).toEqual({ status: "cancelled" });
    expect(existsSync(modelDirectory)).toBe(false);
  });

  it("replaces an incomplete model directory rather than merging into it", async () => {
    // A person deleted one file by hand: the engine reports it missing, and the
    // stale siblings must not survive next to freshly verified ones.
    mkdirSync(modelDirectory, { recursive: true });
    writeFileSync(join(modelDirectory, "encoder.int8.onnx"), "stale");
    writeFileSync(join(modelDirectory, "stray.bin"), "stray");

    const outcome = await run();

    expect(outcome.status).toBe("done");
    expect(readdirSync(modelDirectory).sort()).toEqual(Object.keys(bodies).sort());
    expect(readFileSync(join(modelDirectory, "encoder.int8.onnx"))).toEqual(
      bodies["encoder.int8.onnx"],
    );
  });
});
