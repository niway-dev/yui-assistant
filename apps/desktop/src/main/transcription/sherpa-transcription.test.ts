import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { encodeWav16 } from "@invisible-assistant/overlay-core/wav";
import {
  decodeWav16,
  encodeUtterance,
  meanTokenLogProb,
  parseSherpaResult,
} from "./sherpa-transcription";

/** The two pure pieces of the Parakeet port — the wire format, and the reply shape. */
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

  it("reports one segment carrying the engine's per-token confidence", () => {
    expect(parseSherpaResult(JSON.stringify({ text: " Yeah. ", ys_log_probs: [-0.1] }))).toEqual({
      text: "Yeah.",
      segments: [{ text: "Yeah.", meanTokenLogProb: -0.1 }],
      language: undefined,
    });
  });

  describe("per-token confidence", () => {
    it("averages every token, punctuation included", () => {
      // Matching how the threshold was measured is the whole contract here
      // (`transcript-filter.ts`): excluding the comma would change the mean
      // and quietly invalidate the threshold it is compared against.
      expect(meanTokenLogProb([-0.1, -0.3, -0.2])).toBeCloseTo(-0.2, 10);
    });

    it("carries the mean through to the segment", () => {
      // The reply shape is the real one, from `sherpa-onnx-offline-websocket-server`
      // v1.13.8 with parakeet-tdt-0.6b-v3 — trimmed, values untouched.
      const raw = JSON.stringify({
        lang: "",
        text: "No preguntes qué puede hacer tu país por ti.",
        tokens: [" No", " preg", "unt", "es"],
        ys_log_probs: [-0.001044, -0.000284, -0.007458, -0.000125],
      });
      const parsed = parseSherpaResult(raw);
      expect(parsed.segments).toHaveLength(1);
      expect(parsed.segments[0]?.meanTokenLogProb).toBeCloseTo(-0.00222775, 8);
    });

    it("offers no opinion when the field is absent, empty or not numbers", () => {
      // Each of these must read as "no signal", never as a low score: a low
      // score deletes the segment.
      expect(meanTokenLogProb(undefined)).toBeUndefined();
      expect(meanTokenLogProb([])).toBeUndefined();
      expect(meanTokenLogProb(["-0.5"])).toBeUndefined();
      expect(
        parseSherpaResult(JSON.stringify({ text: "Hi." })).segments[0]?.meanTokenLogProb,
      ).toBeUndefined();
    });

    it("voids the mean when one entry is not finite", () => {
      // -Infinity among real numbers averages to -Infinity, which would drop
      // the segment on a parsing artefact rather than on evidence.
      expect(meanTokenLogProb([-0.1, Number.NEGATIVE_INFINITY])).toBeUndefined();
      expect(meanTokenLogProb([-0.1, Number.NaN])).toBeUndefined();
    });
  });
});

/**
 * Word timings. The fixtures follow the reply shape of
 * `sherpa-onnx-offline-websocket-server` (`text`, `tokens`, `timestamps`,
 * `ys_log_probs`); their values are hand-made, not a capture.
 */
describe("sherpa word timings", () => {
  const withTimestamps = readFileSync(
    join(import.meta.dirname, "__fixtures__/sherpa-result-with-timestamps.json"),
    "utf8",
  );
  const textOnly = readFileSync(
    join(import.meta.dirname, "__fixtures__/sherpa-result-text-only.json"),
    "utf8",
  );

  it("merges sub-word tokens into words at each leading-space marker, punctuation kept on its word", () => {
    const words = parseSherpaResult(withTimestamps, 2_000).segments[0]?.words;
    expect(words?.map((word) => word.text)).toEqual(["No", "preguntes", "qué."]);
  });

  it("converts token seconds to ms, ending each word where the next starts and the last at the audio end", () => {
    const words = parseSherpaResult(withTimestamps, 2_000).segments[0]?.words;
    expect(words?.map(({ startMs, endMs }) => [startMs, endMs])).toEqual([
      [320, 640],
      [640, 1_280],
      [1_280, 2_000],
    ]);
  });

  it("gives each word the mean log probability of its own tokens", () => {
    const words = parseSherpaResult(withTimestamps, 2_000).segments[0]?.words;
    expect(words?.[0]?.logProb).toBeCloseTo(-0.001044, 8);
    expect(words?.[1]?.logProb).toBeCloseTo((-0.000284 - 0.007458 - 0.000125) / 3, 8);
    expect(words?.[2]?.logProb).toBeCloseTo(-0.125, 8);
  });

  it("treats the SentencePiece marker like a leading space", () => {
    const raw = JSON.stringify({
      text: "hello world",
      tokens: ["▁hel", "lo", "▁world"],
      timestamps: [0, 0.2, 0.5],
    });
    const words = parseSherpaResult(raw, 1_000).segments[0]?.words;
    expect(words).toEqual([
      { text: "hello", startMs: 0, endMs: 500 },
      { text: "world", startMs: 500, endMs: 1_000 },
    ]);
  });

  it("keeps the text and no words when the server sent no tokens or timestamps", () => {
    const segment = parseSherpaResult(textOnly, 2_000).segments[0];
    expect(segment?.text).toBe("No preguntes qué.");
    expect(segment && "words" in segment).toBe(false);
  });

  it("drops the words, not the segment, when the arrays disagree in length or hold non-numbers", () => {
    const short = JSON.stringify({ text: "a b", tokens: [" a", " b"], timestamps: [0] });
    const bad = JSON.stringify({ text: "a b", tokens: [" a", " b"], timestamps: [0, "x"] });
    for (const raw of [short, bad]) {
      const segment = parseSherpaResult(raw, 1_000).segments[0];
      expect(segment?.text).toBe("a b");
      expect(segment?.words).toBeUndefined();
    }
  });

  it("never lets a word end before it starts, even when the audio length is unknown", () => {
    const words = parseSherpaResult(withTimestamps).segments[0]?.words;
    expect(words?.every((word) => word.endMs >= word.startMs)).toBe(true);
  });
});
