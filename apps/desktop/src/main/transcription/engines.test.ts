import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LOCAL_TRANSCRIPTION_MODES,
  transcriptionEngineFor,
  transcriptionEngineInstalled,
} from "./engines";
import { SHERPA_VERSION, PARAKEET_MODEL_DIR } from "./sherpa-process";

let userData: string;
beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "engines-"));
});
afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

async function installParakeet(): Promise<void> {
  const bin = join(userData, "runtimes", "sherpa-onnx", SHERPA_VERSION, "bin");
  await mkdir(bin, { recursive: true });
  await writeFile(join(bin, "sherpa-onnx-offline-websocket-server"), "");
  const model = join(userData, "models", "parakeet", PARAKEET_MODEL_DIR);
  await mkdir(model, { recursive: true });
  for (const file of ["encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"]) {
    await writeFile(join(model, file), "");
  }
}

describe("transcriptionEngineFor", () => {
  it("returns one engine per selectable mode, each tagged with the mode it serves", () => {
    for (const mode of LOCAL_TRANSCRIPTION_MODES) {
      expect(transcriptionEngineFor(mode).mode).toBe(mode);
    }
  });

  it("refuses a mode nothing implements rather than falling back to a local engine", () => {
    expect(() => transcriptionEngineFor("gemini-live")).toThrow(/no engine implements/);
  });
});

describe("transcriptionEngineInstalled", () => {
  it("is false until the runtime and all four model files exist", async () => {
    expect(await transcriptionEngineInstalled("local-parakeet", userData, "parakeet")).toBe(false);
    await installParakeet();
    expect(await transcriptionEngineInstalled("local-parakeet", userData, "parakeet")).toBe(true);
  });

  it("is false for a mode no engine implements, rather than throwing", async () => {
    // `transcriptionEngineFor` throws for `gemini-live` on purpose; this
    // question is asked to grey out a choice, so it must answer instead.
    expect(await transcriptionEngineInstalled("gemini-live", userData, "parakeet")).toBe(false);
  });

  it("needs every model file, not just the directory", async () => {
    // A half-finished install is the failure mode the four-file check exists
    // for: a v3 encoder beside v2's tokens decodes to noise (ADR-0022).
    await installParakeet();
    await rm(join(userData, "models", "parakeet", PARAKEET_MODEL_DIR, "tokens.txt"));
    expect(await transcriptionEngineInstalled("local-parakeet", userData, "parakeet")).toBe(false);
  });
});

describe("the Parakeet engine's missing-runtime instructions", () => {
  it("points at the in-app download when only the weights are missing", async () => {
    await installParakeet();
    await rm(join(userData, "models", "parakeet", PARAKEET_MODEL_DIR), { recursive: true });

    const resolution = await transcriptionEngineFor("local-parakeet").locate(userData, "parakeet");

    expect(resolution.ok).toBe(false);
    if (resolution.ok) return;
    expect(resolution.instructions).toMatch(/Download it from Home or Settings/);
    expect(resolution.instructions).not.toMatch(/setup-local-sherpa/);
    expect(resolution.missing.every((m) => m.what === "model")).toBe(true);
  });

  it("still names the setup script when the engine binary itself is missing", async () => {
    const resolution = await transcriptionEngineFor("local-parakeet").locate(userData, "parakeet");

    expect(resolution.ok).toBe(false);
    if (resolution.ok) return;
    expect(resolution.instructions).toMatch(/setup-local-sherpa/);
    expect(resolution.missing.some((m) => m.what === "binary")).toBe(true);
  });
});
