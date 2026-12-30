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
import {
  DIARIZATION_CATALOG,
  type DiarizationCatalog,
  type DiarizationFileRole,
} from "../../shared/models/diarization-catalog";
import type { DownloadProgress } from "../transcription/model-download";
import {
  diarizationModelDirectory,
  diarizationModelPath,
  diarizationModelsInstalled,
  diarizationStagedBytes,
  diarizationStagingDirectory,
  downloadDiarizationModels,
} from "./diarization-download";

// Tiny stand-ins for the real ~29.8 MB bundle. Sizes and digests are computed
// from these bodies so the downloader contract stays real.
const bodies: Record<string, Buffer> = {
  "campplus.onnx": Buffer.from("c".repeat(40)),
  "pyannote.int8.onnx": Buffer.from("p".repeat(60)),
};

const catalog: DiarizationCatalog = {
  id: "diarization-test",
  directory: "diarization-test",
  files: (
    [
      ["embedding", "campplus.onnx"],
      ["segmentation", "pyannote.int8.onnx"],
    ] as Array<[DiarizationFileRole, string]>
  ).map(([role, file]) => {
    const body = bodies[file]!;
    return {
      role,
      file,
      url: `https://example.test/${file}`,
      bytes: body.length,
      sha256: createHash("sha256").update(body).digest("hex"),
      license: role === "embedding" ? "Apache-2.0" : "MIT",
    };
  }),
};
const TOTAL = 100;

let root: string;
let modelDirectory: string;
let requested: string[];
let corruptFile: string | null;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "diarization-download-"));
  modelDirectory = join(root, "models", "diarization", catalog.directory);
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
  return downloadDiarizationModels({
    catalog,
    modelDirectory,
    signal,
    onProgress: (p) => progress.push(p),
    fetchImpl,
  });
}

describe("diarization download paths", () => {
  it("resolves the installed directory and each file by role", () => {
    expect(diarizationModelDirectory(root)).toBe(
      join(root, "models", "diarization", DIARIZATION_CATALOG.directory),
    );
    expect(diarizationModelPath(root, "embedding")).toBe(
      join(
        diarizationModelDirectory(root),
        "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
      ),
    );
    expect(diarizationModelPath(root, "segmentation")).toBe(
      join(diarizationModelDirectory(root), "pyannote-segmentation-3-0.int8.onnx"),
    );
  });

  it("reports the bundle installed only when both catalog files are on disk", () => {
    expect(diarizationModelsInstalled(root)).toBe(false);
    mkdirSync(diarizationModelDirectory(root), { recursive: true });
    const [first, second] = DIARIZATION_CATALOG.files;
    writeFileSync(join(diarizationModelDirectory(root), first!.file), "x");
    expect(diarizationModelsInstalled(root)).toBe(false);
    writeFileSync(join(diarizationModelDirectory(root), second!.file), "y");
    expect(diarizationModelsInstalled(root)).toBe(true);
  });
});

describe("downloadDiarizationModels", () => {
  it("installs both files into the model directory and leaves no staging behind", async () => {
    const progress: DownloadProgress[] = [];
    const outcome = await run(undefined, progress);

    expect(outcome).toEqual({ status: "done", path: modelDirectory });
    for (const [file, body] of Object.entries(bodies)) {
      expect(readFileSync(join(modelDirectory, file))).toEqual(body);
    }
    expect(existsSync(diarizationStagingDirectory(modelDirectory))).toBe(false);
    // One bar for the whole bundle, not two bars that each restart at zero.
    expect(progress.every((p) => p.modelId === catalog.id && p.totalBytes === TOTAL)).toBe(true);
    const received = progress.map((p) => p.receivedBytes);
    expect(received).toEqual([...received].sort((a, b) => a - b));
    expect(received.at(-1)).toBe(TOTAL);
  });

  it("installs nothing when the second file fails its checksum", async () => {
    corruptFile = "pyannote.int8.onnx";
    const outcome = await run();

    expect(outcome.status).toBe("checksum-failed");
    // The loader's directory must never hold a partial bundle.
    expect(existsSync(modelDirectory)).toBe(false);
  });

  it("fetches only the files still missing when retried", async () => {
    corruptFile = "pyannote.int8.onnx";
    await run();
    corruptFile = null;
    requested = [];

    const outcome = await run();

    expect(outcome.status).toBe("done");
    expect(requested).toEqual(["pyannote.int8.onnx"]);
  });

  it("counts verified files already staged toward what is left to download", async () => {
    corruptFile = "pyannote.int8.onnx";
    await run();

    expect(diarizationStagedBytes(catalog, modelDirectory)).toBe(40);
  });

  it("counts the bytes of an in-progress .partial too", async () => {
    corruptFile = "pyannote.int8.onnx";
    await run();
    const staging = diarizationStagingDirectory(modelDirectory);
    writeFileSync(join(staging, "pyannote.int8.onnx.partial"), Buffer.from("p".repeat(12)));

    expect(diarizationStagedBytes(catalog, modelDirectory)).toBe(52);
  });

  it("reports a cancel and installs nothing", async () => {
    const controller = new AbortController();
    controller.abort();
    const aborting = (async (_url: string | URL, init?: RequestInit) => {
      if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
      return new Response("", { status: 200 });
    }) as typeof fetch;

    const outcome = await downloadDiarizationModels({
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
    mkdirSync(modelDirectory, { recursive: true });
    writeFileSync(join(modelDirectory, "campplus.onnx"), "stale");
    writeFileSync(join(modelDirectory, "stray.bin"), "stray");

    const outcome = await run();

    expect(outcome).toEqual({ status: "done", path: modelDirectory });
    expect(readdirSync(modelDirectory).sort()).toEqual(Object.keys(bodies).sort());
    expect(readFileSync(join(modelDirectory, "pyannote.int8.onnx"))).toEqual(
      bodies["pyannote.int8.onnx"],
    );
  });
});
