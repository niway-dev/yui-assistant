import type { TranscriptionMode } from "@invisible-assistant/overlay-core/reasoning-selection";
import { IMPLEMENTED_TRANSCRIPTION_MODES } from "@shared/types";
import type { TranscriptionPort } from "@invisible-assistant/overlay-core/transcription-port";
import type { EngineProcessHandle } from "./engine-process";
import type { RuntimeResolution } from "./runtime-locator";
import { cleanupOrphanedEngine, engineRecordPath } from "./engine-record";
import { createSherpaTranscription } from "./sherpa-transcription";
import { resolveSherpaRuntime, sherpaBinaryPath, startSherpaServer } from "./sherpa-process";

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
    const binary = sherpaBinaryPath(userData);
    const engineMissing = resolution.missing.includes(binary);
    return {
      ok: false,
      missing: resolution.missing.map((expectedPath) => ({
        what: expectedPath === binary ? ("binary" as const) : ("model" as const),
        expectedPath,
      })),
      // Weights are downloaded in-app; the engine ships with the app
      // (ADR-0024), which is not built yet, so a missing binary still needs
      // the development script.
      instructions: engineMissing
        ? "The Parakeet engine is not installed for this app yet (ADR-0024 bundles it into the " +
          "signed app; that is not built). From the repository root run:\n" +
          "  bash apps/desktop/scripts/setup-local-sherpa.sh"
        : "The Parakeet model is not downloaded yet. Download it from Home or Settings.",
    };
  },
  startProcess: (options) =>
    startSherpaServer({ userData: options.userData, engineRunId: options.engineRunId }),
  createPort: createSherpaTranscription,
  // Reaps a child a crashed launch left behind, by the identity its record
  // carries — never by PID alone (`engine-record.ts`).
  cleanupOrphans: (userData) => cleanupOrphanedEngine(engineRecordPath(userData, "sherpa-onnx")),
};

/** The modes a person can actually pick — the one shared list (`@shared/types`). */
export const LOCAL_TRANSCRIPTION_MODES = IMPLEMENTED_TRANSCRIPTION_MODES;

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
