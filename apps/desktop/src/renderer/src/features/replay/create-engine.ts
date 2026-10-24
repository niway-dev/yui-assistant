/**
 * The one seam between the Call replay page and the audio engine.
 *
 * The page only ever talks to the `ReplayEngine` interface; this file decides
 * which implementation backs it. Production uses the mediabunny/Web Audio
 * engine in `engine/replay-engine.ts`; the page tests mock this module and hand
 * back `engine/mock-replay-engine.ts`, so nothing in the page depends on
 * WebCodecs being available.
 */
import type { CallAudioManifest, ReplayAudioSource, ReplayEngine } from "@shared/types";
import { copyTracksFile, renderMixedWav } from "./engine/export-audio";
import { createReplayEngine } from "./engine/replay-engine";

export interface CreateEngineInput {
  source: ReplayAudioSource;
  manifest: CallAudioManifest;
  partIndex: number;
}

export function createEngine(input: CreateEngineInput): ReplayEngine {
  return createReplayEngine(input);
}

/** "Audio · mixed": one mono 16-bit WAV of both tracks as heard (`audio/wav`). */
export function exportMixedAudio(
  source: ReplayAudioSource,
  manifest: CallAudioManifest,
  partIndex: number,
): Promise<Uint8Array> {
  return renderMixedWav(source, manifest, partIndex);
}

/** "Audio · Me and Them separately": the recorded `.mka` with its two tracks, as is (`audio/x-matroska`). */
export function exportTrackFile(source: ReplayAudioSource): Promise<Uint8Array> {
  return copyTracksFile(source);
}
