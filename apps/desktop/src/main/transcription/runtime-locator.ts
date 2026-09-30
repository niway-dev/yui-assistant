import { join } from "node:path";
import { bundledEnginesDirectory, preferBundled } from "./bundled-engines";

/**
 * Where the app looks for local runtimes (spec §5; ADR-0012 Stage 1). Fixed
 * layout under `userData`; never `PATH`, never a package manager.
 *
 * Only the language-model half remains here. The transcription engine keeps
 * its own locator (`sherpa-process.ts`), because it needs a directory of four
 * files rather than a binary and a weight file — and the engine this file was
 * written for is gone (ADR-0025).
 */

export type RuntimeResolution =
  | {
      ok: true;
      binaryPath: string;
      modelPath: string;
      modelId: string;
      /**
       * A separate speech-gate model when an engine needs one, else `null`.
       * Always `null` since ADR-0025: the remaining engine gates on its own
       * per-token confidence (ADR-0023) instead of a second model. Kept on the
       * shape because an engine that needs one is the reason it exists.
       */
      vadModelPath: string | null;
    }
  | {
      ok: false;
      missing: Array<{ what: "binary" | "model"; expectedPath: string }>;
      instructions: string;
    };

/**
 * The layout a local runtime follows (ADR-0012): a binary at
 * `runtimes/<name>/<version>/<name>`, model weights at `models/<engine>/<file>`.
 * A directory-naming convention rather than process behaviour, which is why it
 * is factored here rather than duplicated in `reasoning/llama-process.ts`.
 */
function runtimeBinaryPath(userData: string, name: string, version: string): string {
  return join(userData, "runtimes", name, version, name);
}

function modelsDirectory(userData: string, engine: string): string {
  return join(userData, "models", engine);
}

/**
 * Pinned upstream tag built by `scripts/setup-local-llama.sh`, which imports
 * this constant. Replaces the unused Homebrew-layout label `0.4.0` now that
 * development setup installs a self-contained source build (ADR-0014).
 * The catalog's `runtime` remains a separate model-compatibility claim.
 */
export const LLAMA_SERVER_VERSION = "b10865";

/**
 * The signed app's own copy first (ADR-0024), then the development build that
 * `setup-local-llama.sh` installs under `userData`.
 */
export function llamaBinaryPath(
  userData: string,
  resourcesPath: string | undefined = process.resourcesPath,
): string {
  const engines = bundledEnginesDirectory(resourcesPath);
  return preferBundled(
    engines && join(engines, "llama-server", "llama-server"),
    runtimeBinaryPath(userData, "llama-server", LLAMA_SERVER_VERSION),
  );
}

/**
 * Where every language-model weight file lives. Exported because two
 * subsystems need the directory itself — the locator, to find a model, and the
 * download subsystem, to put one there — and a layout written down twice is a
 * layout that drifts.
 */
export function llamaModelsDirectory(userData: string): string {
  return modelsDirectory(userData, "llm");
}

/**
 * `llm-catalog.json` entries each carry their own exact filename
 * (`entry.file`) — there is no shared naming rule to reconstruct, so this
 * takes the filename directly
 * rather than a model id.
 */
export function llamaModelPath(userData: string, file: string): string {
  return join(llamaModelsDirectory(userData), file);
}
