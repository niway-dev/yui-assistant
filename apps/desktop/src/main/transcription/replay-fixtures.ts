import { readFile } from "node:fs/promises";
import { floatTo16BitPcm } from "@invisible-assistant/overlay-core/audio-math";
import { decodeWav } from "@invisible-assistant/overlay-core/testing";
import { CAPTURE_CHANNELS, SEGMENT_SAMPLE_RATE, type ReplayFixture } from "@shared/types";

/** Test/benchmark only (spec "Testing" e2e): when set, the renderer feeds this audio to the VAD instead of a microphone. Never set in normal use. */
export const REPLAY_ENV = {
  mic: "OVERLAY_REPLAY_WAV_MIC",
  system: "OVERLAY_REPLAY_WAV_SYSTEM",
} as const;

/**
 * Decodes the env-pointed WAV files into the exact shape a capture channel
 * would have produced. `decodeWav` already rejects anything that is not mono
 * 16-bit PCM, so the only remaining contract to enforce here is the sample
 * rate the whole pipeline is fixed at.
 */
export async function loadReplayFixtures(
  env: NodeJS.ProcessEnv,
  readFileImpl: typeof readFile = readFile,
): Promise<ReplayFixture[]> {
  const fixtures: ReplayFixture[] = [];
  for (const channel of CAPTURE_CHANNELS) {
    const path = env[REPLAY_ENV[channel]];
    if (!path) continue;
    const wav = decodeWav(new Uint8Array(await readFileImpl(path)));
    if (wav.sampleRate !== SEGMENT_SAMPLE_RATE) {
      throw new Error(`replay fixture ${path} must be 16 kHz mono 16-bit PCM`);
    }
    fixtures.push({
      channel,
      sampleRate: SEGMENT_SAMPLE_RATE,
      pcm16: floatTo16BitPcm(wav.samples),
    });
  }
  return fixtures;
}
