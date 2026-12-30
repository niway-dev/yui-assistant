import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  MkvOutputFormat,
  Output,
} from "mediabunny";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decodeWav } from "@invisible-assistant/overlay-core/testing";
import {
  decodeMkaTrackToWav,
  float32ToPcm16,
  mixToMono,
  resampleTo16k,
  withMkaTrackWav,
} from "./mka-to-wav";

/** 20 ms mono CELT Opus frame of silence (TOC 0xF8): a real packet, no encoder needed. */
const OPUS_SILENCE = new Uint8Array([0xf8, 0xff, 0xfe]);

function opusHead(channels: number, inputSampleRate = 48_000, preSkip = 312): Uint8Array {
  const head = new Uint8Array(19);
  head.set(new TextEncoder().encode("OpusHead"), 0);
  const view = new DataView(head.buffer);
  head[8] = 1;
  head[9] = channels;
  view.setUint16(10, preSkip, true);
  view.setUint32(12, inputSampleRate, true);
  view.setUint16(16, 0, true);
  head[18] = 0;
  return head;
}

async function fakeMka(trackCount: number, frames: number): Promise<Uint8Array> {
  const target = new BufferTarget();
  const output = new Output({ format: new MkvOutputFormat(), target });
  const sources = Array.from({ length: trackCount }, () => {
    const source = new EncodedAudioPacketSource("opus");
    output.addAudioTrack(source);
    return source;
  });
  await output.start();
  const decoderConfig = {
    codec: "opus",
    sampleRate: 48_000,
    numberOfChannels: 1,
    description: opusHead(1),
  };
  for (let i = 0; i < frames; i += 1) {
    for (const source of sources) {
      await source.add(
        new EncodedPacket(OPUS_SILENCE.slice(), "key", i * 0.02, 0.02),
        i === 0 ? { decoderConfig } : undefined,
      );
    }
  }
  await output.finalize();
  return new Uint8Array(target.buffer!);
}

describe("mixToMono", () => {
  it("copies a mono track and averages multi-channel tracks", () => {
    expect(Array.from(mixToMono([new Float32Array([0.5, -0.5])], 2))).toEqual([0.5, -0.5]);
    const mixed = mixToMono([new Float32Array([1, 0, -1]), new Float32Array([0, 1, 1])], 3);
    expect(Array.from(mixed)).toEqual([0.5, 0.5, 0]);
  });
});

describe("resampleTo16k", () => {
  it("uses 3:1 boxcar averaging at 48 kHz", () => {
    const input = new Float32Array([1, 2, 3, 4, 5, 6]);
    expect(Array.from(resampleTo16k(input, 48_000))).toEqual([2, 5]);
  });

  it("passes 16 kHz through unchanged", () => {
    const input = new Float32Array([0.1, 0.2, 0.3]);
    const out = resampleTo16k(input, 16_000);
    expect(Array.from(out)).toEqual(Array.from(input));
    expect(out).not.toBe(input);
  });

  it("uses linear interpolation at other rates", () => {
    const input = new Float32Array([0, 1, 2, 3, 4]);
    expect(Array.from(resampleTo16k(input, 32_000))).toEqual([0, 2, 4]);
    expect(Array.from(resampleTo16k(new Float32Array([0, 1, 2, 3]), 24_000))).toEqual([0, 1.5, 3]);
  });
});

describe("float32ToPcm16", () => {
  it("clamps samples and writes little-endian 16-bit PCM", () => {
    const bytes = float32ToPcm16(new Float32Array([0, 1, -1, 2, -2]));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(Array.from({ length: 5 }, (_, i) => view.getInt16(i * 2, true))).toEqual([
      0, 32767, -32768, 32767, -32768,
    ]);
  });
});

describe("decodeMkaTrackToWav", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "mka-to-wav-test-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("demuxes the requested track and decodes it to 16 kHz mono 16-bit WAV", async () => {
    const mkaPath = join(dir, "audio.mka");
    await writeFile(mkaPath, await fakeMka(2, 50));
    const wav = await decodeMkaTrackToWav(mkaPath, 1);
    const decoded = decodeWav(wav);
    expect(decoded.sampleRate).toBe(16_000);
    // 50 x 20 ms = 1 s at 16 kHz (pre-skip trims a few ms at the start).
    expect(decoded.samples.length).toBeGreaterThanOrEqual(15_000);
    expect(decoded.samples.length).toBeLessThanOrEqual(16_000);
    expect(decoded.samples.every((sample) => Math.abs(sample) < 1e-6)).toBe(true);
  });

  it("rejects a track index the file does not have", async () => {
    const mkaPath = join(dir, "audio.mka");
    await writeFile(mkaPath, await fakeMka(1, 2));
    await expect(decodeMkaTrackToWav(mkaPath, 1)).rejects.toThrow(/no track 1/);
  });

  it("writes the temp WAV in os.tmpdir and removes it in finally", async () => {
    const mkaPath = join(dir, "audio.mka");
    await writeFile(mkaPath, await fakeMka(1, 5));
    let seenPath = "";
    const bytes = await withMkaTrackWav(mkaPath, 0, undefined, async (wavPath) => {
      seenPath = wavPath;
      expect(wavPath.startsWith(tmpdir())).toBe(true);
      expect(existsSync(wavPath)).toBe(true);
      return readFile(wavPath);
    });
    expect(bytes.byteLength).toBeGreaterThan(44);
    expect(existsSync(seenPath)).toBe(false);
  });

  it("honors an already-aborted signal without decoding", async () => {
    const mkaPath = join(dir, "audio.mka");
    await writeFile(mkaPath, await fakeMka(1, 2));
    const controller = new AbortController();
    controller.abort();
    await expect(decodeMkaTrackToWav(mkaPath, 0, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
