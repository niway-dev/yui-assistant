import { access } from "node:fs/promises";
import { join } from "node:path";

/**
 * Where the app looks for the local transcription runtime (spec §5; ADR-0012
 * Stage 1). Fixed layout under `userData`; never `PATH`, never a package
 * manager. Plan 2 replaces this function's body with catalog resolution and
 * download — its signature and return type stay.
 */
export const WHISPER_SERVER_VERSION = "v1.9.2";
export const DEFAULT_WHISPER_MODEL_ID = "large-v3-turbo";

const MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9.-]*$/i;

export type RuntimeResolution =
  | { ok: true; binaryPath: string; modelPath: string; modelId: string }
  | {
      ok: false;
      missing: Array<{ what: "binary" | "model"; expectedPath: string }>;
      instructions: string;
    };

export function whisperBinaryPath(userData: string): string {
  return join(userData, "runtimes", "whisper-server", WHISPER_SERVER_VERSION, "whisper-server");
}

/**
 * Where every Whisper weight file lives. Exported because two subsystems need
 * the directory itself — the locator, to find a model, and the download
 * subsystem, to put one there — and a layout written down twice is a layout
 * that drifts.
 */
export function whisperModelsDirectory(userData: string): string {
  return join(userData, "models", "whisper");
}

export function whisperModelPath(userData: string, modelId: string): string {
  return join(whisperModelsDirectory(userData), `ggml-${modelId}.bin`);
}

/**
 * What to tell the person, per missing piece. The two halves have different
 * answers now: the app can fetch a model itself (Settings → Transcription
 * model), and it cannot fetch the engine — ADR-0012 keeps binary distribution
 * in Stage 2, because shipping an executable this app runs needs a signed,
 * notarised release channel rather than a URL and a checksum.
 *
 * The strings stay literals here rather than i18n keys: this text is a
 * diagnostic detail the main process hands the renderer, which frames it with
 * the translated `transcription.error`, and the main process builds a
 * translator only for native chrome (the tray).
 */
export function setupInstructions(
  userData: string,
  modelId: string,
  missing: ReadonlyArray<"binary" | "model">,
): string {
  const lines: string[] = [];
  if (missing.includes("binary")) {
    lines.push(
      "The local Whisper engine is not installed for this app yet, and the app cannot download it (see docs/adr/0012-local-runtime-binaries.md — binary distribution is Stage 2). From the repository root run:",
      `  bash apps/desktop/scripts/setup-local-runtimes.sh --user-data "${userData}" --model ${modelId}`,
      missing.includes("model")
        ? "It builds whisper-server from the pinned whisper.cpp tag, and the same command also places the model file."
        : "It builds whisper-server from the pinned whisper.cpp tag.",
    );
  }
  if (missing.includes("model")) {
    lines.push(
      `The ${modelId} model is not on this machine yet. Open Settings, find "Transcription model", and download it there.`,
    );
  }
  return lines.join("\n");
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw error;
  }
}

export async function resolveWhisperRuntime(
  userData: string,
  modelId: string,
): Promise<RuntimeResolution> {
  if (!MODEL_ID_PATTERN.test(modelId)) {
    throw new Error(`runtime-locator: invalid model id "${modelId}"`);
  }
  const binaryPath = whisperBinaryPath(userData);
  const modelPath = whisperModelPath(userData, modelId);
  const missing: Array<{ what: "binary" | "model"; expectedPath: string }> = [];
  if (!(await exists(binaryPath))) missing.push({ what: "binary", expectedPath: binaryPath });
  if (!(await exists(modelPath))) missing.push({ what: "model", expectedPath: modelPath });
  if (missing.length > 0) {
    return {
      ok: false,
      missing,
      instructions: setupInstructions(
        userData,
        modelId,
        missing.map((entry) => entry.what),
      ),
    };
  }
  return { ok: true, binaryPath, modelPath, modelId };
}
