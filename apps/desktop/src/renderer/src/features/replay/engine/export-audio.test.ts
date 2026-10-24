import { describe, expect, it } from "vitest";
import { copyTracksFile, mixBlockInto, renderMixedWav } from "./export-audio";
import { FakeDecoder, FakeTrackDecoder, fakeManifest } from "./engine-test-doubles";

function int16At(wav: Uint8Array, index: number): number {
  return new DataView(wav.buffer, wav.byteOffset).getInt16(44 + index * 2, true);
}

describe("mixBlockInto", () => {
  it("places a block at its session time", () => {
    const out = new Int16Array(10);
    mixBlockInto(out, 1_000, {
      startMs: 5,
      sampleRate: 1_000,
      samples: new Float32Array([0.5, 0.5]),
    });
    expect(Array.from(out)).toEqual([0, 0, 0, 0, 0, 16384, 16384, 0, 0, 0]);
  });

  it("clips the sum of two loud tracks instead of wrapping around", () => {
    const out = new Int16Array(2);
    const loud = { startMs: 0, sampleRate: 1_000, samples: new Float32Array([0.9, -0.9]) };
    mixBlockInto(out, 1_000, loud);
    mixBlockInto(out, 1_000, loud);
    expect(Array.from(out)).toEqual([32767, -32768]);
  });

  it("resamples a 48 kHz block down to the output rate", () => {
    const out = new Int16Array(16);
    mixBlockInto(out, 16_000, {
      startMs: 0,
      sampleRate: 48_000,
      samples: new Float32Array(48).fill(0.25),
    });
    expect(Array.from(out).every((v) => v === 8192)).toBe(true);
  });
});

describe("renderMixedWav", () => {
  it("sums both tracks into one mono 16-bit WAV as long as the part", async () => {
    const decoder = new FakeDecoder(2_000, [
      new FakeTrackDecoder({ durationMs: 2_000, sampleRate: 1_000 }),
      new FakeTrackDecoder({ durationMs: 2_000, sampleRate: 1_000 }),
    ]);
    const wav = await renderMixedWav(
      { size: async () => 0, read: async () => new Uint8Array() },
      fakeManifest(2_000),
      0,
      { sampleRate: 1_000, openDecoder: async () => decoder },
    );
    expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe("RIFF");
    expect(new DataView(wav.buffer).getUint32(24, true)).toBe(1_000);
    expect(wav.byteLength).toBe(44 + 2_000 * 2);
    // Each fake track is a constant 0.5: the mix clips at full scale.
    expect(int16At(wav, 0)).toBe(32767);
    expect(decoder.disposed).toBe(true);
  });

  it("refuses a part that does not exist", async () => {
    await expect(
      renderMixedWav(
        { size: async () => 0, read: async () => new Uint8Array() },
        fakeManifest(1_000),
        3,
      ),
    ).rejects.toThrow(/no audio part 4/);
  });
});

describe("copyTracksFile", () => {
  it("returns the file bytes as-is through bounded range reads", async () => {
    const file = Uint8Array.from({ length: 10 }, (_, i) => i);
    const reads: [number, number][] = [];
    const bytes = await copyTracksFile({
      size: async () => file.byteLength,
      read: async (offset, length) => {
        reads.push([offset, length]);
        return file.slice(offset, offset + length);
      },
    });
    expect(Array.from(bytes)).toEqual(Array.from(file));
    expect(reads).toEqual([[0, 10]]);
  });

  it("stops at a short file instead of returning zero padding", async () => {
    const bytes = await copyTracksFile({
      size: async () => 8,
      read: async (offset) => (offset === 0 ? new Uint8Array([1, 2, 3]) : new Uint8Array()),
    });
    expect(Array.from(bytes)).toEqual([1, 2, 3]);
  });
});
