import { describe, expect, it } from "vitest";
import type { CallAudioPart } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { createIpcAudioSource } from "./audio-source";

const PART: CallAudioPart = {
  index: 0,
  startedAt: 0,
  durationMs: 1_000,
  tracks: [{ track: "me", source: "mic", device: null }],
  gaps: [],
  bytes: 1_284,
  audioBytes: 1_234,
  peaksBytes: 50,
};

describe("IPC audio source", () => {
  it("takes the file size from the manifest and reads audio.mka by range", async () => {
    const bytes = Uint8Array.from({ length: 1_234 }, (_, i) => i % 256);
    const state = installFakeApi({ callAudioFiles: { s1: { audio: bytes } } });
    const source = createIpcAudioSource("s1", PART);
    expect(await source.size()).toBe(1_234);
    expect(Array.from(await source.read(10, 3))).toEqual([10, 11, 12]);
    expect(state.callAudioReadCalls.at(-1)).toEqual({
      sessionId: "s1",
      file: "audio",
      offset: 10,
      length: 3,
    });
  });

  it("reports a part still recording as size 0", async () => {
    installFakeApi();
    expect(await createIpcAudioSource("s1", { ...PART, audioBytes: null }).size()).toBe(0);
  });
});
