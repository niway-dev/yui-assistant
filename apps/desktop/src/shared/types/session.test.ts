import { describe, expect, it } from "vitest";
import { DEFAULT_LLM_MODEL_ID } from "../models/llm-catalog";
import { sessionKindOf } from "@invisible-assistant/overlay-core/session-store";
import { isSessionSettings, readSessionSettings, recordableSessionSettings } from "./session";
import { isSessionWindowLayout } from "./session-window";

const ANSWERS = {
  version: 1,
  tier: "LOCAL",
  vendor: "LLAMA_CPP",
  modelId: DEFAULT_LLM_MODEL_ID,
  localModelId: DEFAULT_LLM_MODEL_ID,
} as const;

describe("isSessionSettings", () => {
  it("accepts a complete settings object and rejects a wrong mode or missing answers", () => {
    expect(
      isSessionSettings({
        audioMode: "both",
        captureDisplayId: null,
        transcriptionMode: "local-parakeet",
        answers: ANSWERS,
      }),
    ).toBe(true);
    expect(
      isSessionSettings({
        audioMode: "stereo",
        captureDisplayId: null,
        transcriptionMode: "local-parakeet",
        answers: ANSWERS,
      }),
    ).toBe(false);
    expect(
      isSessionSettings({
        audioMode: "both",
        captureDisplayId: null,
        transcriptionMode: "local-parakeet",
        reasoningMode: "gemini",
      }),
    ).toBe(false);
    expect(isSessionSettings(null)).toBe(false);
  });
});

describe("readSessionSettings", () => {
  /**
   * A session recorded before ADR-0025 says `local-whisper`. Rejecting it made
   * the record read as corrupt, and the digest then fell back to the global
   * reasoning mode instead of the one the session itself ran with.
   */
  it("accepts a retired transcription mode and normalises it, keeping the rest", () => {
    expect(
      readSessionSettings({
        audioMode: "microphone",
        captureDisplayId: null,
        transcriptionMode: "local-whisper",
        answers: ANSWERS,
        transcriptionModelId: "large-v3-turbo",
      }),
    ).toEqual({
      audioMode: "microphone",
      captureDisplayId: null,
      transcriptionMode: "local-parakeet",
      answers: ANSWERS,
      transcriptionModelId: "large-v3-turbo",
    });
  });

  it("still rejects an unknown transcription mode and a malformed record", () => {
    const base = { audioMode: "both", captureDisplayId: null, answers: ANSWERS };
    expect(readSessionSettings({ ...base, transcriptionMode: "nonsense" })).toBeNull();
    expect(readSessionSettings(null)).toBeNull();
  });
});

describe("isSessionWindowLayout", () => {
  it("accepts the two widget states and nothing else", () => {
    expect(isSessionWindowLayout({ widget: "collapsed" })).toBe(true);
    expect(isSessionWindowLayout({ widget: "expanded" })).toBe(true);
    expect(isSessionWindowLayout({ widget: "wide" })).toBe(false);
    expect(isSessionWindowLayout({})).toBe(false);
    expect(isSessionWindowLayout(null)).toBe(false);
  });

  /** The panel is its own window now — a widget window reporting one is a stale sender, and its widget state is still the only thing main sizes from. */
  it("ignores a panel field a stale renderer still sends", () => {
    expect(isSessionWindowLayout({ widget: "collapsed", panel: true })).toBe(true);
  });
});

describe("session kind (ADR-0088)", () => {
  const complete = {
    audioMode: "microphone",
    captureDisplayId: null,
    transcriptionMode: "local-parakeet",
    answers: ANSWERS,
  } as const;

  it("isSessionSettings accepts a valid or absent kind and rejects another", () => {
    expect(isSessionSettings({ ...complete, kind: "solo" })).toBe(true);
    expect(isSessionSettings({ ...complete })).toBe(true);
    expect(isSessionSettings({ ...complete, kind: "duet" })).toBe(false);
  });

  it("a stored record without kind reads as call", () => {
    const read = readSessionSettings({ ...complete });
    expect(read).not.toBeNull();
    expect(read).not.toHaveProperty("kind");
    expect(sessionKindOf(read)).toBe("call");
  });

  it("recordableSessionSettings copies kind only when defined", () => {
    expect(recordableSessionSettings({ ...complete, kind: "solo" }).kind).toBe("solo");
    expect(recordableSessionSettings({ ...complete })).not.toHaveProperty("kind");
  });
});
