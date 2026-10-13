import { describe, expect, it } from "vitest";
import type { LogFields } from "@shared/types/log";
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

  it("drops a string under a key the allowlist misses, keeping only its length", () => {
    const out = redactFields(
      {
        detail: "the client's card number is 4111",
        summary: "abcde",
        message: "abcdef",
        response: "abcdefg",
      },
      HOME,
    )!;
    expect(out).toEqual({ detailChars: 32, summaryChars: 5, messageChars: 6, responseChars: 7 });
    expect(JSON.stringify(out)).not.toContain("card number");
  });

  it("keeps a string under an allowlisted key verbatim", () => {
    const out = redactFields({ reason: "user cancelled" }, HOME)!;
    expect(out.reason).toBe("user cancelled");
  });

  it("length-converts a string under a key already ending in Chars, and passes a number under it through unchanged", () => {
    const asString = redactFields({ transcriptChars: "not actually a count" }, HOME)!;
    expect(asString.transcriptChars).toBeUndefined();
    expect(asString.transcriptCharsChars).toBe(20);
    expect(JSON.stringify(asString)).not.toContain("not actually");

    const asNumber = redactFields({ noteChars: 12 }, HOME)!;
    expect(asNumber).toEqual({ noteChars: 12 });
  });

  it("turns an object or array smuggled through a cast into a type tag, never its contents", () => {
    const out = redactFields(
      { blob: { secret: "leak" }, list: ["leak"] } as unknown as LogFields,
      HOME,
    )!;
    expect(out.blob).toBe("[object]");
    expect(out.list).toBe("[object]");
    expect(JSON.stringify(out)).not.toContain("leak");
  });

  it("reduces a path under the home directory to its basename", () => {
    const out = redactFields(
      { file: `${HOME}/Library/Application Support/desktop/sessions/s1/events.jsonl` },
      HOME,
    )!;
    expect(out.file).toBe("events.jsonl");
  });

  it("hides an API-key-shaped value", () => {
    const out = redactFields({ reason: "AIzaSyB1_this-looks-like-a-real-google-key-xyz" }, HOME)!;
    expect(out.reason).toBe("[redacted]");
  });

  it("truncates a long value under an allowlisted key and flags it", () => {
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

  it("strips an Anthropic key whole, not only its sk- head (ADR-0031)", () => {
    expect(
      redactMessage(
        "invalid x-api-key sk-ant-api03-AbC_dEf-123456789xyzXYZ-0987654321_abcdefAA rejected",
        HOME,
      ),
    ).toBe("invalid x-api-key [redacted] rejected");
    const out = redactFields({ reason: "sk-ant-api03-AbC_dEf-123456789xyz" }, HOME)!;
    expect(out.reason).toBe("[redacted]");
  });

  it("truncates past its cap and keeps the head", () => {
    const message = "y".repeat(50);
    const truncated = redactMessage(message, HOME, 10);
    expect(truncated).toBe(`${"y".repeat(10)}…`);
    expect(truncated.startsWith("yyyyyyyyyy")).toBe(true);
  });
});
