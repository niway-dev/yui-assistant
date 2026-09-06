/**
 * Minimal RIFF/WAVE container for mono 16-bit PCM — the one shape this
 * product ever hands to a transcription engine (spec §3, §6). Pure: bytes in,
 * bytes out. `testing/audio-fixtures.ts`'s `encodeWav` delegates here so
 * there is exactly one header writer in the package.
 */

const HEADER_BYTES = 44;

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
}

export function encodeWav16(pcm16: Uint8Array, sampleRate: number): Uint8Array {
  if (pcm16.byteLength % 2 !== 0) {
    throw new Error("encodeWav16: pcm16 byte length must be even (16-bit samples)");
  }
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const out = new Uint8Array(HEADER_BYTES + pcm16.byteLength);
  const view = new DataView(out.buffer);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + pcm16.byteLength, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, pcm16.byteLength, true);
  out.set(pcm16, HEADER_BYTES);
  return out;
}
