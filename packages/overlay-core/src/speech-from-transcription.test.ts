import { describe, expect, it } from "vitest";
import { confidenceFromMeanLogProb, speechFromTranscription } from "./speech-from-transcription";
import type { TranscriptionResponse } from "./transcription-port";

const response = (
  segments: Array<{ text: string; meanTokenLogProb?: number }>,
): TranscriptionResponse => ({
  text: segments.map((s) => s.text).join(" "),
  segments: segments.map((s) => ({ text: s.text, meanTokenLogProb: s.meanTokenLogProb })),
  language: "en",
});

describe("speechFromTranscription", () => {
  it("labels mic as me and system as them, with t = onset and durationMs = audio length", () => {
    const me = speechFromTranscription(
      {
        channel: "mic",
        startedAt: 1_000,
        closedAt: 3_400,
        response: response([{ text: "hello there" }]),
      },
      [],
    );
    expect(me).toEqual({
      t: 1_000,
      kind: "speech",
      speaker: "me",
      text: "hello there",
      durationMs: 2_400,
    });
    const them = speechFromTranscription(
      {
        channel: "system",
        startedAt: 5_000,
        closedAt: 6_000,
        response: response([{ text: "hi" }]),
      },
      [],
    );
    expect(them?.speaker).toBe("them");
  });

  it("drops hallucinated segments (low token confidence, bracketed tags, junk phrases) and joins the rest", () => {
    const event = speechFromTranscription(
      {
        channel: "system",
        startedAt: 0,
        closedAt: 1_000,
        response: response([
          { text: "[BLANK_AUDIO]" },
          { text: "Thank you for watching" },
          { text: "real words", meanTokenLogProb: -0.05 },
          { text: "ghost", meanTokenLogProb: -0.9 },
          { text: "more real" },
        ]),
      },
      [],
    );
    expect(event?.text).toBe("real words more real");
  });

  it("returns null when nothing survives", () => {
    expect(
      speechFromTranscription(
        { channel: "mic", startedAt: 0, closedAt: 500, response: response([{ text: "(music)" }]) },
        [],
      ),
    ).toBeNull();
  });

  it("flags a mic turn that echoes a recent them turn, never a them turn", () => {
    const phrase = "we can ship on friday if the security review passes";
    const flagged = speechFromTranscription(
      {
        channel: "mic",
        startedAt: 10_000,
        closedAt: 12_000,
        response: response([{ text: phrase }]),
      },
      [{ t: 4_000, speaker: "them", text: phrase }],
    );
    expect(flagged?.echo).toBe(true);
    const outsideWindow = speechFromTranscription(
      {
        channel: "mic",
        startedAt: 30_000,
        closedAt: 32_000,
        response: response([{ text: phrase }]),
      },
      [{ t: 4_000, speaker: "them", text: phrase }],
    );
    expect(outsideWindow?.echo).toBeUndefined();
    const them = speechFromTranscription(
      {
        channel: "system",
        startedAt: 10_000,
        closedAt: 12_000,
        response: response([{ text: phrase }]),
      },
      [{ t: 4_000, speaker: "them", text: phrase }],
    );
    expect(them?.echo).toBeUndefined();
  });

  describe("reporting a dropped segment", () => {
    it("reports the reason and the score, so a threshold can be calibrated", () => {
      const dropped: unknown[] = [];
      const event = speechFromTranscription(
        {
          channel: "mic",
          startedAt: 1_000,
          closedAt: 2_000,
          response: response([{ text: "Okay.", meanTokenLogProb: -0.547 }]),
        },
        [],
        { onDropped: (d) => dropped.push(d) },
      );

      expect(event).toBeNull();
      expect(dropped).toEqual([
        { reason: "low-token-confidence", text: "Okay.", meanTokenLogProb: -0.547 },
      ]);
    });

    it("says nothing when every segment is kept", () => {
      const dropped: unknown[] = [];
      speechFromTranscription(
        {
          channel: "mic",
          startedAt: 1_000,
          closedAt: 2_000,
          response: response([{ text: "Real speech.", meanTokenLogProb: -0.047 }]),
        },
        [],
        { onDropped: (d) => dropped.push(d) },
      );

      expect(dropped).toEqual([]);
    });

    /**
     * The margin real speech keeps above the -0.3 gate is what ADR-0023 asked
     * to measure before any tuning, and a log of drops alone cannot show it:
     * every engine segment is reported, kept or not, with its score.
     */
    it("scores every engine segment, kept and dropped alike", () => {
      const scored: unknown[] = [];
      speechFromTranscription(
        {
          channel: "system",
          startedAt: 1_000,
          closedAt: 2_000,
          response: response([
            { text: "Real speech.", meanTokenLogProb: -0.047 },
            { text: "Okay.", meanTokenLogProb: -0.547 },
          ]),
        },
        [],
        { onScored: (s) => scored.push(s) },
      );

      expect(scored).toEqual([
        { kept: true, reason: null, chars: 12, meanTokenLogProb: -0.047 },
        { kept: false, reason: "low-token-confidence", chars: 5, meanTokenLogProb: -0.547 },
      ]);
    });

    /** The owner asked to see the Dice score behind every echo verdict, kept or flagged. */
    it("reports the echo score of every microphone turn, and none for system turns", () => {
      const echoes: unknown[] = [];
      const them = [{ t: 500, speaker: "them" as const, text: "what is a react hook exactly" }];
      speechFromTranscription(
        {
          channel: "mic",
          startedAt: 1_000,
          closedAt: 2_000,
          response: response([{ text: "what is a react hook exactly" }]),
        },
        them,
        { onEchoScored: (e) => echoes.push(e) },
      );
      speechFromTranscription(
        {
          channel: "system",
          startedAt: 1_000,
          closedAt: 2_000,
          response: response([{ text: "what is a react hook exactly" }]),
        },
        them,
        { onEchoScored: (e) => echoes.push(e) },
      );
      expect(echoes).toEqual([{ isEcho: true, similarity: 1, words: 6 }]);
    });

    it("keeps working with no reporter attached", () => {
      expect(
        speechFromTranscription(
          {
            channel: "mic",
            startedAt: 1_000,
            closedAt: 2_000,
            response: response([{ text: "Okay.", meanTokenLogProb: -0.547 }]),
          },
          [],
        ),
      ).toBeNull();
    });
  });
});

describe("confidence and words on the speech event", () => {
  const sherpa = (
    meanTokenLogProb: number | undefined,
    words?: { text: string; startMs: number; endMs: number }[],
  ): TranscriptionResponse => ({
    text: "hello world",
    segments: [{ text: " hello world ", meanTokenLogProb, ...(words ? { words } : {}) }],
    language: undefined,
  });

  it("turns the mean token log probability into a 0..1 confidence", () => {
    const event = speechFromTranscription(
      { channel: "system", startedAt: 0, closedAt: 1_000, response: sherpa(Math.log(0.8)) },
      [],
    );
    expect(event?.confidence).toBeCloseTo(0.8, 10);
  });

  it("clamps a confidence a rounding engine pushed above 1, and maps very low scores near 0", () => {
    expect(confidenceFromMeanLogProb(0.001)).toBe(1);
    expect(confidenceFromMeanLogProb(-50)).toBeGreaterThanOrEqual(0);
    expect(confidenceFromMeanLogProb(-50)).toBeLessThan(1e-20);
    expect(confidenceFromMeanLogProb(Number.NaN)).toBeUndefined();
    expect(confidenceFromMeanLogProb(undefined)).toBeUndefined();
  });

  it("writes no confidence when the engine gave no score, so old and whisper-shaped results stay as they were", () => {
    const event = speechFromTranscription(
      { channel: "system", startedAt: 0, closedAt: 1_000, response: sherpa(undefined) },
      [],
    );
    expect(event).toEqual({
      t: 0,
      kind: "speech",
      speaker: "them",
      text: "hello world",
      durationMs: 1_000,
    });
  });

  it("carries word times as whole ms relative to the event's t, in the stored {w, s, e} shape", () => {
    const event = speechFromTranscription(
      {
        channel: "system",
        startedAt: 50_000,
        closedAt: 51_000,
        response: sherpa(-0.01, [
          { text: "hello", startMs: 120.4, endMs: 480.6 },
          { text: "world", startMs: 480.6, endMs: 1_000 },
        ]),
      },
      [],
    );
    expect(event?.t).toBe(50_000);
    expect(event?.words).toEqual([
      { w: "hello", s: 120, e: 481 },
      { w: "world", s: 481, e: 1_000 },
    ]);
  });

  it("does not change what the hallucination gate drops: a low score still removes the turn", () => {
    const event = speechFromTranscription(
      {
        channel: "system",
        startedAt: 0,
        closedAt: 1_000,
        response: sherpa(-0.9, [{ text: "ghost", startMs: 0, endMs: 500 }]),
      },
      [],
    );
    expect(event).toBeNull();
  });

  it("keeps confidence and words on an echo-flagged mic turn", () => {
    const phrase = "we can ship on friday if the security review passes";
    const event = speechFromTranscription(
      {
        channel: "mic",
        startedAt: 10_000,
        closedAt: 12_000,
        response: {
          text: phrase,
          segments: [
            {
              text: phrase,
              meanTokenLogProb: -0.05,
              words: [{ text: "we", startMs: 0, endMs: 100 }],
            },
          ],
          language: undefined,
        },
      },
      [{ t: 4_000, speaker: "them", text: phrase }],
    );
    expect(event?.echo).toBe(true);
    expect(event?.confidence).toBeCloseTo(Math.exp(-0.05), 10);
    expect(event?.words).toEqual([{ w: "we", s: 0, e: 100 }]);
  });
});
