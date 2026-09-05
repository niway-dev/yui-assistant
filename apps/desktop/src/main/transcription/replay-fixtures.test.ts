import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeWav } from "@invisible-assistant/overlay-core/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadReplayFixtures } from "./replay-fixtures";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "replay-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("loadReplayFixtures", () => {
  it("returns nothing when the env vars are unset", async () => {
    expect(await loadReplayFixtures({})).toEqual([]);
  });

  it("decodes a 16 kHz mono WAV per channel into pcm16", async () => {
    const path = join(dir, "sys.wav");
    await writeFile(
      path,
      encodeWav({ sampleRate: 16000, samples: new Float32Array([0, 0.5, -0.5]) }),
    );

    const fixtures = await loadReplayFixtures({ OVERLAY_REPLAY_WAV_SYSTEM: path });

    expect(fixtures).toHaveLength(1);
    expect(fixtures[0]).toMatchObject({ channel: "system", sampleRate: 16000 });
    expect(fixtures[0]!.pcm16.byteLength).toBe(6);
  });

  it("rejects a WAV that is not 16 kHz mono", async () => {
    const path = join(dir, "bad.wav");
    await writeFile(path, encodeWav({ sampleRate: 48000, samples: new Float32Array([0]) }));

    await expect(loadReplayFixtures({ OVERLAY_REPLAY_WAV_MIC: path })).rejects.toThrow(
      /16 kHz mono/,
    );
  });
});
