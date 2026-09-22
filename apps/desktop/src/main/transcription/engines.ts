import type { TranscriptionMode } from "@invisible-assistant/overlay-core/reasoning-selection";
import type { TranscriptionPort } from "@invisible-assistant/overlay-core/transcription-port";
import type { RuntimeResolution } from "./runtime-locator";
import { resolveWhisperRuntime } from "./runtime-locator";
import { createSherpaTranscription } from "./sherpa-transcription";
import { resolveSherpaRuntime, startSherpaServer } from "./sherpa-process";
import { createWhisperServerTranscription } from "./whisper-server-transcription";
import { cleanupOrphanedWhisperServer, startWhisperServer } from "./whisper-process";
import type { WhisperProcessHandle } from "./whisper-process";

/**
 * The two local transcription engines this app can run, behind one shape
 * (ADR-0017). `TranscriptionService` holds no knowledge of either: it asks
 * for the engine a session chose and drives whatever comes back.
 *
 * Both are child processes, because that is the only thing that works —
 * sherpa-onnx's N-API addon throws "External buffers are not allowed" inside
 * Electron, and `utilityProcess` runs the same Node. The shapes differ only
 * in their protocol (HTTP multipart against whisper-server, a binary
 * websocket frame against sherpa-onnx) and in what readiness means, both of
 * which each adapter hides.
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
  }): Promise<WhisperProcessHandle>;
  createPort(baseUrl: string): TranscriptionPort;
  /** Reaps a child a previous launch left behind, before this run spawns its own. */
  cleanupOrphans(userData: string): Promise<unknown>;
}

const whisper: TranscriptionEngine = {
  mode: "local-whisper",
  locate: resolveWhisperRuntime,
  startProcess: startWhisperServer,
  createPort: createWhisperServerTranscription,
  cleanupOrphans: cleanupOrphanedWhisperServer,
};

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
        "(ADR-0012 keeps binary distribution in Stage 2). From the repository root run:\n" +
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
  "local-whisper",
  "local-parakeet",
] as const satisfies readonly TranscriptionMode[];

export function transcriptionEngineFor(mode: TranscriptionMode): TranscriptionEngine {
  if (mode === "local-parakeet") return parakeet;
  if (mode === "local-whisper") return whisper;
  throw new Error(`transcription: no engine implements "${mode}"`);
}

/** Whether a mode can run on this machine right now — what Home greys out a choice with. */
export async function transcriptionEngineInstalled(
  mode: TranscriptionMode,
  userData: string,
  modelId: string,
): Promise<boolean> {
  if (mode === "gemini-live") return false;
  const resolution = await transcriptionEngineFor(mode).locate(userData, modelId);
  return resolution.ok;
}
