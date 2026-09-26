import { describe, expect, it } from "vitest";
import { speechFromTranscription } from "./speech-from-transcription";
import type { TranscriptionResponse } from "./transcription-port";

const response = (
  segments: Array<{ text: string; noSpeechProb?: number; meanTokenLogProb?: number }>,
): TranscriptionResponse => ({
  text: segments.map((s) => s.text).join(" "),
  segments: segments.map((s) => ({
    text: s.text,
    noSpeechProb: s.noSpeechProb,
    meanTokenLogProb: s.meanTokenLogProb,
  })),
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

  it("drops hallucinated segments (no_speech_prob, bracketed tags, junk phrases) and joins the rest", () => {
    const event = speechFromTranscription(
      {
        channel: "system",
        startedAt: 0,
        closedAt: 1_000,
        response: response([
          { text: "[BLANK_AUDIO]" },
          { text: "Thank you for watching" },
          { text: "real words", noSpeechProb: 0.1 },
          { text: "ghost", noSpeechProb: 0.95 },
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
