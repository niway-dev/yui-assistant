import type { TranscriptionMode } from "@invisible-assistant/overlay-core/reasoning-selection";
import type { TranscriptionPort } from "@invisible-assistant/overlay-core/transcription-port";
import type { EngineProcessHandle } from "./engine-process";
import type { RuntimeResolution } from "./runtime-locator";
import { createSherpaTranscription } from "./sherpa-transcription";
import { resolveSherpaRuntime, startSherpaServer } from "./sherpa-process";

/**
 * The local transcription engine this app runs, behind one shape.
 * `TranscriptionService` holds no knowledge of it: it asks for the engine a
 * session chose and drives whatever comes back.
 *
 * **One engine, and the shape stays.** ADR-0017 introduced this indirection for
 * two engines and ADR-0025 removed the second, so this is now a single
 * implementation behind an interface — deliberately. The seam is what let a
 * checkpoint be swapped (ADR-0022) and an engine be measured against another
 * before being deleted, and it is what a replacement would arrive through. It
 * costs one file.
 *
 * It is a child process because that is the only thing that works:
 * sherpa-onnx's N-API addon throws "External buffers are not allowed" inside
 * Electron, and `utilityProcess` runs the same Node.
 *
 * `gemini-live` has no adapter: the mode exists on the preference axis (D14)
 * and nothing implements it, so asking for it here is a programming error
 * rather than a silent fallback to a local engine the person did not choose.
 */
export interface TranscriptionEngine {
  mode: TranscriptionMode;
  /** Resolves binaries and weights, or explains exactly what is missing and how to install it. */
  locate(userData: string, modelId: string): Promise<RuntimeResolution>;
  startProcess(options: {
    binaryPath: string;
    modelPath: string;
    vadModelPath?: string | null;
    userData: string;
    engineRunId: string;
  }): Promise<EngineProcessHandle>;
  createPort(baseUrl: string): TranscriptionPort;
  /** Reaps a child a previous launch left behind, before this run spawns its own. */
  cleanupOrphans(userData: string): Promise<unknown>;
}

const parakeet: TranscriptionEngine = {
  mode: "local-parakeet",
  // The service's contract is "a binary and a model file"; this engine needs a
  // directory of four files instead, so it checks its own layout and returns
  // paths `startProcess` below does not read. Same answer shape, so the
  // service's missing-runtime message works unchanged.
  locate: async (userData, modelId) => {
    const resolution = await resolveSherpaRuntime(userData);
    if (resolution.ok) {
      return {
        ok: true,
        binaryPath: "parakeet",
        modelPath: "parakeet",
        modelId,
        vadModelPath: null,
      };
    }
    return {
      ok: false,
      missing: resolution.missing.map((expectedPath) => ({ what: "model" as const, expectedPath })),
      instructions:
        "The Parakeet engine is not installed for this app yet, and the app cannot download it " +
        "(ADR-0024 bundles engines into the signed app; that is not built). From the repository root run:\n" +
        "  bash apps/desktop/scripts/setup-local-sherpa.sh",
    };
  },
  startProcess: (options) => startSherpaServer({ userData: options.userData }),
  createPort: createSherpaTranscription,
  // Nothing to reap: this engine writes no record file, so a leftover child
  // cannot be identified as ours and is left alone rather than guessed at.
  cleanupOrphans: async () => "none",
};

/** The modes a person can actually pick, in the order Home lists them. */
export const LOCAL_TRANSCRIPTION_MODES = [
  "local-parakeet",
] as const satisfies readonly TranscriptionMode[];

export function transcriptionEngineFor(mode: TranscriptionMode): TranscriptionEngine {
  if (mode === "local-parakeet") return parakeet;
  throw new Error(`transcription: no engine implements "${mode}"`);
}

/** Whether a mode can run on this machine right now — what Home greys out a choice with. */
export async function transcriptionEngineInstalled(
  mode: TranscriptionMode,
  userData: string,
  modelId: string,
): Promise<boolean> {
  if (mode !== "local-parakeet") return false;
  const resolution = await transcriptionEngineFor(mode).locate(userData, modelId);
  return resolution.ok;
}
