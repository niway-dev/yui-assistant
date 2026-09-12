import { describe, expect, it } from "vitest";
import { MAX_FIELD_CHARS, redactFields, redactMessage } from "./redact";

const HOME = "/Users/someone";

describe("redactFields", () => {
  it("replaces a content-named field with its character count, never the text", () => {
    const out = redactFields({ question: "what is our price?", answerChars: 12 }, HOME)!;
    expect(out.question).toBeUndefined();
    expect(out.questionChars).toBe(18);
    expect(out.answerChars).toBe(12);
    expect(JSON.stringify(out)).not.toContain("price");
  });

  it("covers every content-ish key name", () => {
    const out = redactFields(
      {
        transcript: "ab",
        prompt: "abc",
        instruction: "abcd",
        content: "abcde",
        note: "abcdef",
        body: "a",
        caption: "ab",
        text: "abc",
      },
      HOME,
    )!;
    expect(out).toEqual({
      transcriptChars: 2,
      promptChars: 3,
      instructionChars: 4,
      contentChars: 5,
      noteChars: 6,
      bodyChars: 1,
      captionChars: 2,
      textChars: 3,
    });
  });

  it("reduces a path under the home directory to its basename", () => {
    const out = redactFields(
      { file: `${HOME}/Library/Application Support/desktop/sessions/s1/events.jsonl` },
      HOME,
    )!;
    expect(out.file).toBe("events.jsonl");
  });

  it("hides an API-key-shaped value", () => {
    const out = redactFields({ key: "AIzaSyB1_this-looks-like-a-real-google-key-xyz" }, HOME)!;
    expect(out.key).toBe("[redacted]");
  });

  it("truncates a long value and flags it", () => {
    const out = redactFields({ reason: "x".repeat(500) }, HOME)!;
    expect(String(out.reason)).toHaveLength(MAX_FIELD_CHARS + 1); // the ellipsis
    expect(out.reason_truncated).toBe(true);
  });

  it("passes primitives through and returns undefined for nothing", () => {
    expect(redactFields({ ms: 12, ok: true, nothing: null }, HOME)).toEqual({
      ms: 12,
      ok: true,
      nothing: null,
    });
    expect(redactFields(undefined, HOME)).toBeUndefined();
  });
});

describe("redactMessage", () => {
  it("strips home paths and api keys from a free-form message", () => {
    expect(redactMessage(`failed reading ${HOME}/secret/notes.md`, HOME)).toBe(
      "failed reading notes.md",
    );
    expect(redactMessage("bad key AIzaSyB1_this-looks-like-a-real-google-key-xyz", HOME)).toBe(
      "bad key [redacted]",
    );
  });
});
