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

/**
 * The one layout both local runtimes share (ADR-0012): a binary at
 * `runtimes/<name>/<version>/<name>`, model weights at
 * `models/<engine>/<file>`. Genuinely the same rule for whisper and llama — a
 * directory-naming convention, not process behaviour — so it is the one
 * piece of this file factored for reuse rather than duplicated in
 * `reasoning/llama-process.ts`.
 */
function runtimeBinaryPath(userData: string, name: string, version: string): string {
  return join(userData, "runtimes", name, version, name);
}

function modelsDirectory(userData: string, engine: string): string {
  return join(userData, "models", engine);
}

export function whisperBinaryPath(userData: string): string {
  return runtimeBinaryPath(userData, "whisper-server", WHISPER_SERVER_VERSION);
}

/**
 * Where every Whisper weight file lives. Exported because two subsystems need
 * the directory itself — the locator, to find a model, and the download
 * subsystem, to put one there — and a layout written down twice is a layout
 * that drifts.
 */
export function whisperModelsDirectory(userData: string): string {
  return modelsDirectory(userData, "whisper");
}

export function whisperModelPath(userData: string, modelId: string): string {
  return join(whisperModelsDirectory(userData), `ggml-${modelId}.bin`);
}

/**
 * The llama-server generation this layout expects — a *filesystem path
 * segment*, whose only job is to equal whatever an installer writes to
 * `<userData>/runtimes/llama-server/<version>/llama-server`. Unlike
 * `WHISPER_SERVER_VERSION` — a whisper.cpp release tag the setup script
 * builds from source — this is not an upstream llama.cpp git ref: ADR-0012
 * names Homebrew's `llama.cpp` formula as an acceptable interim source for
 * this one binary, and Homebrew's own release cadence (verified locally on
 * 2026-09-08: formula version `0.4.0`, `llama-server --version` reporting
 * `0.4.0 (build 10809, commit 5266f24da)`) is the right scheme for this
 * constant, because Homebrew is what ADR-0012 names as the interim source.
 * This constant is a hand-maintained label for "the generation of
 * llama-server on disk", the same role `WHISPER_SERVER_VERSION` plays,
 * bumped by whoever next writes the install step (`task-2-report.md`, and
 * `docs/progress.md`'s "Why the binary is still Stage 2" — nothing installs
 * this binary yet, so this constant only builds a path nothing populates).
 *
 * `llm-catalog.json` separately records `runtime: "b10865"`, llama.cpp's
 * own per-commit build tag — already a different number from this one, and
 * **deliberately never reconciled with it** (M1, `final-review.md`): that
 * field is a *compatibility claim about a weight file* ("this GGUF is known
 * to run under this llama.cpp generation"), a fact about the file that has
 * nothing to do with which generation happens to be installed on a given
 * machine. Forcing the two to agree would make one of them lie. Nothing
 * reads `entry.runtime` today (both catalog validators only assert it is a
 * non-empty string), so the mismatch changes nothing yet — it starts to
 * matter only once something first installs the binary, at which point
 * *this* constant must match the generation that install step actually
 * writes, or `llamaBinaryPath` never resolves and availability stays
 * `false` with no diagnostic pointing at why. See `docs/progress.md`'s
 * "Phase 11 — Local reasoning" entry for the full reasoning.
 */
export const LLAMA_SERVER_VERSION = "0.4.0";

export function llamaBinaryPath(userData: string): string {
  return runtimeBinaryPath(userData, "llama-server", LLAMA_SERVER_VERSION);
}

/**
 * Where every language-model weight file lives. Mirrors
 * `whisperModelsDirectory` for the same two-subsystem reason (locator finds
 * a model, the download subsystem places one).
 */
export function llamaModelsDirectory(userData: string): string {
  return modelsDirectory(userData, "llm");
}

/**
 * Unlike Whisper's `ggml-<id>.bin` naming convention, `llm-catalog.json`
 * entries each carry their own exact filename (`entry.file`) — there is no
 * shared naming rule to reconstruct, so this takes the filename directly
 * rather than a model id.
 */
export function llamaModelPath(userData: string, file: string): string {
  return join(llamaModelsDirectory(userData), file);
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
