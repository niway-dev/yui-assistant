/**
 * The one seam between the Call replay page and the real audio engine (WP2).
 *
 * Today it hands back the timer-driven mock and stub export helpers, so the
 * page works and is testable before `engine/replay-engine.ts` and
 * `engine/export-audio.ts` exist. At integration, swap the bodies below for
 * the real calls (one line each, marked INTEGRATION) and nothing else in the
 * page changes.
 */
import type {
  CallAudioManifest,
  CallAudioTrack,
  ReplayAudioSource,
  ReplayEngine,
} from "@shared/types";
import { createMockReplayEngine } from "./engine/mock-replay-engine";

export interface CreateEngineInput {
  source: ReplayAudioSource;
  manifest: CallAudioManifest;
  partIndex: number;
}

export function createEngine(input: CreateEngineInput): ReplayEngine {
  // INTEGRATION: return createReplayEngine(input);  (from "./engine/replay-engine")
  const part = input.manifest.parts[input.partIndex]!;
  return createMockReplayEngine({
    durationMs: part.durationMs ?? 0,
    tracks: part.tracks.map((info) => info.track) as CallAudioTrack[],
  });
}

/** "Audio · mixed": one mono 16-bit WAV of both tracks as heard (`audio/wav`). */
export async function exportMixedAudio(
  _source: ReplayAudioSource,
  _manifest: CallAudioManifest,
  _partIndex: number,
): Promise<Uint8Array> {
  // INTEGRATION: return renderMixedWav(source, manifest, partIndex);  (from "./engine/export-audio")
  throw new Error("Mixed audio export is not available in this build yet.");
}

/** "Audio · Me and Them separately": the recorded `.mka` with its two tracks, as is (`audio/x-matroska`). */
export async function exportTrackFile(source: ReplayAudioSource): Promise<Uint8Array> {
  // INTEGRATION: return copyTracksFile(source);  (from "./engine/export-audio")
  return source.read(0, await source.size());
}
