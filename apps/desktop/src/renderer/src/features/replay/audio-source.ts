import type { CallAudioPart, ReplayAudioSource } from "@shared/types";

/**
 * A stored part's `audio.mka` as a `ReplayAudioSource`: its size from the
 * manifest, its bytes by range over `window.api.callAudio.read` (main
 * resolves the path; the renderer never sees one).
 */
export function createIpcAudioSource(sessionId: string, part: CallAudioPart): ReplayAudioSource {
  return {
    size: async () => part.audioBytes ?? 0,
    read: (offset, length) =>
      window.api.callAudio.read({
        sessionId,
        partIndex: part.index,
        file: "audio",
        offset,
        length,
      }),
  };
}
