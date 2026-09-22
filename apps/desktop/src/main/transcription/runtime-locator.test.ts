import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resolveWhisperRuntime,
  vadModelPath,
  whisperBinaryPath,
  whisperModelPath,
} from "./runtime-locator";

// `access` is mocked (delegating to the real implementation by default) so the
// "propagates a non-not-found error" test below can force one EACCES-shaped
// rejection without a portable way to reproduce a real permission error
// (root-dependent `chmod 000`, and CI runs a Windows leg).
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, access: vi.fn(actual.access) };
});

let userData: string;
beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "runtime-locator-"));
});
afterEach(async () => {
  vi.mocked(access).mockClear();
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
    // Both missing says both: the script for the engine the app cannot fetch,
    // and Settings for the model it can.
    expect(result.instructions).toContain("setup-local-runtimes.sh");
    expect(result.instructions).toContain("--model large-v3-turbo");
    expect(result.instructions).toContain("Settings");
  });

  it("sends a missing model to the Settings control rather than the shell script", async () => {
    await mkdir(join(userData, "runtimes", "whisper-server", "v1.9.2"), { recursive: true });
    await writeFile(whisperBinaryPath(userData), "");
    const result = await resolveWhisperRuntime(userData, "small.en");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missing.map((m) => m.what)).toEqual(["model"]);
    expect(result.instructions).toContain("small.en");
    expect(result.instructions).toContain("Settings");
    expect(result.instructions).not.toContain("setup-local-runtimes.sh");
  });

  it("still prints the script for a missing engine, which the app cannot download", async () => {
    await mkdir(join(userData, "models", "whisper"), { recursive: true });
    await writeFile(whisperModelPath(userData, "large-v3-turbo"), "");
    const result = await resolveWhisperRuntime(userData, "large-v3-turbo");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missing.map((m) => m.what)).toEqual(["binary"]);
    expect(result.instructions).toContain("setup-local-runtimes.sh");
    expect(result.instructions).toContain("--model large-v3-turbo");
    expect(result.instructions).not.toContain("Settings");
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
      vadModelPath: null,
    });
  });

  it("includes the Silero VAD model when it is installed", async () => {
    await mkdir(join(userData, "runtimes", "whisper-server", "v1.9.2"), { recursive: true });
    await writeFile(whisperBinaryPath(userData), "");
    await mkdir(join(userData, "models", "whisper"), { recursive: true });
    await writeFile(whisperModelPath(userData, "small.en"), "");
    await mkdir(join(userData, "models", "vad"), { recursive: true });
    await writeFile(vadModelPath(userData), "");
    const result = await resolveWhisperRuntime(userData, "small.en");
    expect(result.ok && result.vadModelPath).toBe(
      join(userData, "models", "vad", "ggml-silero-v5.1.2.bin"),
    );
  });

  it("rejects a model id that could escape the models directory", async () => {
    await expect(resolveWhisperRuntime(userData, "../evil")).rejects.toThrow(/model id/);
  });

  it("propagates a non-not-found filesystem error instead of reporting it as missing", async () => {
    const permissionError = Object.assign(new Error("EACCES: permission denied, access"), {
      code: "EACCES",
    });
    vi.mocked(access).mockRejectedValueOnce(permissionError);
    await expect(resolveWhisperRuntime(userData, "large-v3-turbo")).rejects.toBe(permissionError);
  });
});
