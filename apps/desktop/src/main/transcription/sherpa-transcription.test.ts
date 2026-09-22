import { describe, expect, it } from "vitest";
import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";
import { decodeWav16, encodeUtterance, parseSherpaResult } from "./sherpa-transcription";

/** Spike coverage (`spike/streaming-stt`): the two pure pieces of the Parakeet port — the wire format, and the reply shape. */
describe("sherpa transcription wire format", () => {
  it("round-trips the WAV the app itself produces", () => {
    const pcm = new Uint8Array(8);
    new DataView(pcm.buffer).setInt16(0, 16384, true);
    const { sampleRate, samples } = decodeWav16(encodeWav16(pcm, 16000));
    expect(sampleRate).toBe(16000);
    expect(samples.length).toBe(4);
    expect(samples[0]).toBeCloseTo(0.5, 3);
  });

  it("frames an utterance as sample rate, byte length, then float32 samples", () => {
    const payload = encodeUtterance(new Float32Array([0.25, -0.25]), 16000);
    const view = new DataView(payload.buffer);
    expect(view.getInt32(0, true)).toBe(16000);
    expect(view.getInt32(4, true)).toBe(8);
    expect(view.getFloat32(8, true)).toBeCloseTo(0.25, 6);
  });

  it("rejects a payload that is not a WAV rather than sending noise to the engine", () => {
    expect(() => decodeWav16(new Uint8Array(16))).toThrow(/RIFF/);
  });

  it("keeps no segment for an empty result, so a silent utterance adds nothing", () => {
    expect(parseSherpaResult(JSON.stringify({ text: "  " }))).toEqual({
      text: "",
      segments: [],
      language: undefined,
    });
  });

  it("reports one segment with no no_speech_prob, which this engine does not have", () => {
    expect(parseSherpaResult(JSON.stringify({ text: " Yeah. ", ys_log_probs: [-0.1] }))).toEqual({
      text: "Yeah.",
      segments: [{ text: "Yeah.", noSpeechProb: undefined }],
      language: undefined,
    });
  });
});
