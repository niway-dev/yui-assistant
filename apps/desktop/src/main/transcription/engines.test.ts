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
import { whisperBinaryPath, whisperModelPath } from "./runtime-locator";

let userData: string;
beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "engines-"));
});
afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

async function installWhisper(): Promise<void> {
  await mkdir(join(userData, "runtimes", "whisper-server", "v1.9.2"), { recursive: true });
  await writeFile(whisperBinaryPath(userData), "");
  await mkdir(join(userData, "models", "whisper"), { recursive: true });
  await writeFile(whisperModelPath(userData, "large-v3-turbo"), "");
}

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
  it("is false for each engine until its own runtime and weights exist", async () => {
    expect(await transcriptionEngineInstalled("local-whisper", userData, "large-v3-turbo")).toBe(
      false,
    );
    expect(await transcriptionEngineInstalled("local-parakeet", userData, "large-v3-turbo")).toBe(
      false,
    );
  });

  it("reports each engine independently — installing one does not vouch for the other", async () => {
    await installWhisper();
    expect(await transcriptionEngineInstalled("local-whisper", userData, "large-v3-turbo")).toBe(
      true,
    );
    expect(await transcriptionEngineInstalled("local-parakeet", userData, "large-v3-turbo")).toBe(
      false,
    );

    await installParakeet();
    expect(await transcriptionEngineInstalled("local-parakeet", userData, "large-v3-turbo")).toBe(
      true,
    );
  });

  it("is never true for the unimplemented cloud mode", async () => {
    await installWhisper();
    expect(await transcriptionEngineInstalled("gemini-live", userData, "large-v3-turbo")).toBe(
      false,
    );
  });

  it("names the missing pieces and the command that installs them", async () => {
    const resolution = await transcriptionEngineFor("local-parakeet").locate(
      userData,
      "large-v3-turbo",
    );
    expect(resolution.ok).toBe(false);
    if (resolution.ok) return;
    expect(resolution.instructions).toContain("setup-local-sherpa.sh");
    expect(resolution.missing.map((entry) => entry.expectedPath).join(" ")).toContain(
      "encoder.int8.onnx",
    );
  });
});
