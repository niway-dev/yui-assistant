import { describe, expect, it } from "vitest";
import {
  BufferSource,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedPacketSink,
  Input,
  MkvOutputFormat,
  OGG,
  Output,
} from "mediabunny";
import { buildOpusHead } from "../../recording/recorder-timeline";
import { copyTracksFile, exportTrackFiles, mixBlockInto, renderMixedWav } from "./export-audio";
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

/** A 20 ms mono CELT Opus frame of silence (TOC 0xF8): a real packet, no encoder needed. */
const OPUS_SILENCE = new Uint8Array([0xf8, 0xff, 0xfe]);

/**
 * A `.mka` shaped like the recorder's: one Opus track per voice, written with
 * mediabunny from hand-made packets. `marks[i]` is the first byte of every
 * packet of track `i`, so a test can tell the voices apart after the copy.
 */
async function fakeMka(frames: number, marks: number[]): Promise<Uint8Array> {
  const target = new BufferTarget();
  const output = new Output({ format: new MkvOutputFormat(), target });
  const sources = marks.map(() => {
    const source = new EncodedAudioPacketSource("opus");
    output.addAudioTrack(source);
    return source;
  });
  await output.start();
  const decoderConfig = {
    codec: "opus",
    sampleRate: 48_000,
    numberOfChannels: 1,
    description: buildOpusHead({ channels: 1, inputSampleRate: 48_000, preSkip: 312 }),
  };
  for (let i = 0; i < frames; i += 1) {
    for (const [index, source] of sources.entries()) {
      const data = OPUS_SILENCE.slice();
      data[1] = marks[index]!;
      await source.add(
        new EncodedPacket(data, "key", i * 0.02, 0.02),
        i === 0 ? { decoderConfig } : undefined,
      );
    }
  }
  await output.finalize();
  return new Uint8Array(target.buffer!);
}

function sourceOf(bytes: Uint8Array) {
  return {
    size: async () => bytes.byteLength,
    read: async (offset: number, length: number) => bytes.slice(offset, offset + length),
  };
}

async function oggPackets(bytes: Uint8Array): Promise<EncodedPacket[]> {
  const input = new Input({ formats: [OGG], source: new BufferSource(bytes) });
  const [track] = await input.getAudioTracks();
  expect(await track!.getCodec()).toBe("opus");
  const packets: EncodedPacket[] = [];
  for await (const packet of new EncodedPacketSink(track!).packets()) packets.push(packet);
  input.dispose();
  return packets;
}

describe("exportTrackFiles", () => {
  it("writes each voice to its own Ogg Opus file, packets copied untouched and the same length", async () => {
    const mka = await fakeMka(50, [0xa1, 0xb2]);
    const files = await exportTrackFiles(sourceOf(mka), fakeManifest(1_000), 0);
    expect(files.map((file) => file.track)).toEqual(["me", "them"]);
    const [me, them] = await Promise.all(files.map((file) => oggPackets(file.bytes)));
    expect(new TextDecoder().decode(files[0]!.bytes.subarray(0, 4))).toBe("OggS");
    expect(me).toHaveLength(50);
    expect(them).toHaveLength(50);
    // No re-encode: the bytes that went in come out, each voice in its own file.
    expect(me!.every((packet) => packet.data[1] === 0xa1)).toBe(true);
    expect(them!.every((packet) => packet.data[1] === 0xb2)).toBe(true);
  });

  it("exports only the voice a one-track call recorded, under the right name", async () => {
    const mka = await fakeMka(5, [0xc3]);
    const files = await exportTrackFiles(sourceOf(mka), fakeManifest(100, ["them"]), 0);
    expect(files.map((file) => file.track)).toEqual(["them"]);
    const packets = await oggPackets(files[0]!.bytes);
    expect(packets.every((packet) => packet.data[1] === 0xc3)).toBe(true);
  });

  it("refuses a part that does not exist", async () => {
    await expect(
      exportTrackFiles(sourceOf(new Uint8Array()), fakeManifest(1_000), 2),
    ).rejects.toThrow(/no audio part 3/);
  });
});
