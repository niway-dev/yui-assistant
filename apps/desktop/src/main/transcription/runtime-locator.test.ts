import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveWhisperRuntime, whisperBinaryPath, whisperModelPath } from "./runtime-locator";

let userData: string;
beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "runtime-locator-"));
});
afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

describe("resolveWhisperRuntime", () => {
  it("reports both paths missing with the setup command when nothing is installed", async () => {
    const result = await resolveWhisperRuntime(userData, "large-v3-turbo");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missing.map((m) => m.what)).toEqual(["binary", "model"]);
    expect(result.missing[0]!.expectedPath).toBe(
      join(userData, "runtimes", "whisper-server", "v1.9.2", "whisper-server"),
    );
    expect(result.missing[1]!.expectedPath).toBe(
      join(userData, "models", "whisper", "ggml-large-v3-turbo.bin"),
    );
    expect(result.instructions).toContain("setup-local-runtimes.sh");
    expect(result.instructions).toContain("--model large-v3-turbo");
  });

  it("resolves when both files exist, naming the model by whisper.cpp convention", async () => {
    await mkdir(join(userData, "runtimes", "whisper-server", "v1.9.2"), { recursive: true });
    await writeFile(whisperBinaryPath(userData), "");
    await mkdir(join(userData, "models", "whisper"), { recursive: true });
    await writeFile(whisperModelPath(userData, "small.en"), "");
    const result = await resolveWhisperRuntime(userData, "small.en");
    expect(result).toEqual({
      ok: true,
      binaryPath: whisperBinaryPath(userData),
      modelPath: whisperModelPath(userData, "small.en"),
      modelId: "small.en",
    });
  });

  it("rejects a model id that could escape the models directory", async () => {
    await expect(resolveWhisperRuntime(userData, "../evil")).rejects.toThrow(/model id/);
  });
});
