import { describe, expect, it } from "vitest";
import { coalesceBlocks, type DecodedBlock, type PcmChunk } from "./decoder";

async function* chunks(list: PcmChunk[]): AsyncGenerator<PcmChunk> {
  for (const chunk of list) yield chunk;
}

function packet(timestampMs: number, sampleRate = 1_000, value = 1): PcmChunk {
  // 20 ms per packet.
  return {
    timestampMs,
    sampleRate,
    samples: new Float32Array((sampleRate * 20) / 1000).fill(value),
  };
}

async function collect(list: PcmChunk[], blockMs = 100) {
  const out: DecodedBlock[] = [];
  for await (const block of coalesceBlocks(chunks(list), blockMs)) out.push(block);
  return out;
}

describe("coalesceBlocks", () => {
  it("joins 20 ms packets into blocks of the requested length", async () => {
    const blocks = await collect(Array.from({ length: 12 }, (_, i) => packet(i * 20)));
    expect(blocks.map((b) => [b.startMs, b.samples.length])).toEqual([
      [0, 100],
      [100, 100],
      [200, 40],
    ]);
  });

  it("closes a block at a timestamp jump so later audio is not pulled earlier", async () => {
    const blocks = await collect([packet(0), packet(20), packet(500), packet(520)]);
    expect(blocks.map((b) => [b.startMs, b.samples.length])).toEqual([
      [0, 40],
      [500, 40],
    ]);
  });

  it("tolerates millisecond rounding between packets", async () => {
    const blocks = await collect([packet(0), packet(21), packet(40)]);
    expect(blocks).toHaveLength(1);
  });

  it("drops samples before sessionMs 0 (Opus pre-skip)", async () => {
    const blocks = await collect([packet(-6.5), packet(13.5)]);
    expect(blocks[0]?.startMs).toBe(0);
    expect(blocks[0]?.samples.length).toBe(13 + 20);
  });
});
