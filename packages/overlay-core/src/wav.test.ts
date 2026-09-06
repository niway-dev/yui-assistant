import { describe, expect, it } from "vitest";
import { floatTo16BitPcm } from "./audio-math";
import { decodeWav } from "./testing";
import { encodeWav16 } from "./wav";

describe("encodeWav16", () => {
  it("writes the canonical 44-byte header for 16 kHz mono 16-bit PCM", () => {
    const pcm16 = floatTo16BitPcm(new Float32Array([0.25, -0.25]));
    const wav = encodeWav16(pcm16, 16000);
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const ascii = (offset: number, length: number) =>
      Array.from({ length }, (_, i) => String.fromCharCode(view.getUint8(offset + i))).join("");
    expect(wav.byteLength).toBe(44 + 4);
    expect(ascii(0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + 4);
    expect(ascii(8, 4)).toBe("WAVE");
    expect(ascii(12, 4)).toBe("fmt ");
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(28, true)).toBe(32000); // byte rate
    expect(view.getUint16(32, true)).toBe(2); // block align
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(4);
  });

  it("round-trips through the existing decoder", () => {
    const samples = new Float32Array([0, 0.5, -0.5, 0.999]);
    const decoded = decodeWav(encodeWav16(floatTo16BitPcm(samples), 16000));
    expect(decoded.sampleRate).toBe(16000);
    expect(decoded.samples.length).toBe(4);
    expect(decoded.samples[1]).toBeCloseTo(0.5, 3);
  });
});
