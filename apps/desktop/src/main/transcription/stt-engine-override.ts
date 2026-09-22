import type { TranscriptionServiceDeps } from "./transcription-service";
import { createSherpaTranscription } from "./sherpa-transcription";
import { resolveSherpaRuntime, startSherpaServer } from "./sherpa-process";

/**
 * **Spike code (`spike/streaming-stt`), not a shipped feature.** Swaps the
 * transcription engine for Parakeet through the service's existing injection
 * seams (`locate` / `startProcess` / `createPort`) when
 * `INVISIBLE_STT_ENGINE=parakeet` is set, and changes nothing otherwise.
 *
 * Returns an empty object — not `null` — in every ordinary launch, so the
 * composition root spreads it unconditionally and reads as one line.
 *
 * An environment variable rather than a setting, on purpose: a real engine
 * choice belongs in `AppSettings` with a Settings row, a catalog entry and an
 * ADR. This exists only so the engine can be *felt* in the running app —
 * pressed, spoken into, judged — before any of that is designed.
 *
 * It reuses the seams the benchmark already uses, so nothing in the service
 * changes for the spike. That is itself a finding: the port abstraction holds,
 * and a second engine needs no surgery in `transcription-service.ts`.
 */
export function sttEngineOverride(env: NodeJS.ProcessEnv): Partial<TranscriptionServiceDeps> {
  if (env["INVISIBLE_STT_ENGINE"] !== "parakeet") return {};
  return {
    // The service's contract wants a binary and a model path; this engine
    // takes a directory of four files, so the check is its own and the paths
    // handed back are placeholders `startProcess` below ignores.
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
        missing: resolution.missing.map((expectedPath) => ({
          what: "model" as const,
          expectedPath,
        })),
        instructions:
          "Parakeet is not installed for this app yet. From the repository root run:\n" +
          "  bash apps/desktop/scripts/setup-local-sherpa.sh",
      };
    },
    startProcess: (options) => startSherpaServer({ userData: options.userData }),
    createPort: (baseUrl) => createSherpaTranscription(baseUrl),
    // No orphan record is written by this engine, so there is nothing to clean.
    cleanupOrphans: async () => "none",
  };
}
