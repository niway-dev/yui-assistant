import { mkdtemp, open, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createEventLogWriter,
  isValidSessionEvent,
  parseEventLog,
  readEventLog,
} from "./event-log";
import { buildScreenshotImageRef, isPlausibleRelativeImageRef } from "./screenshot-ref";
import type { SessionEvent } from "./session-context";

const speech: SessionEvent = { t: 1, kind: "speech", speaker: "them", text: "hello there" };
const screen: SessionEvent = { t: 2, kind: "screen", imageRef: "shots/1.png", caption: "slide 3" };
const ask: SessionEvent = { t: 3, kind: "ask", question: "what is D22?", answer: "the length cut" };
const askAboutTheCall: SessionEvent = { t: 6, kind: "ask", question: null, answer: "nothing yet" };
const checklist: SessionEvent = { t: 4, kind: "checklist", itemId: "c1", status: "done" };
const flaggedSpeech: SessionEvent = {
  t: 5,
  kind: "speech",
  speaker: "me",
  text: "echoed",
  echo: true,
};

describe("isValidSessionEvent", () => {
  it("keeps a speech event that carries confidence and words, and one with a malformed extra field", () => {
    // The two fields are display data for the Call replay: a reader that
    // dropped the whole line over one of them would lose the spoken text.
    expect(
      isValidSessionEvent({
        t: 1,
        kind: "speech",
        speaker: "them",
        text: "hi there",
        confidence: 0.93,
        words: [
          { w: "hi", s: 0, e: 200 },
          { w: "there", s: 200, e: 600 },
        ],
      }),
    ).toBe(true);
    expect(
      isValidSessionEvent({ t: 1, kind: "speech", speaker: "me", text: "hi", words: "nope" }),
    ).toBe(true);
  });

  it.each([
    ["speech", speech],
    ["screen", screen],
    ["ask", ask],
    ["ask about the call (question: null)", askAboutTheCall],
    ["checklist", checklist],
    ["flagged speech", flaggedSpeech],
  ])("accepts a well-formed %s event", (_label, event) => {
    expect(isValidSessionEvent(event)).toBe(true);
  });

  it.each([
    ["null", null],
    ["a plain string", "not an object"],
    ["a number", 42],
    ["an array", [1, 2, 3]],
    ["missing t", { kind: "speech", speaker: "them", text: "x" }],
    ["non-numeric t", { t: "1", kind: "speech", speaker: "them", text: "x" }],
    ["unknown kind", { t: 1, kind: "mystery" }],
    ["speech with bad speaker", { t: 1, kind: "speech", speaker: "someone", text: "x" }],
    ["speech missing text", { t: 1, kind: "speech", speaker: "them" }],
    ["speech with echo: false", { t: 1, kind: "speech", speaker: "them", text: "x", echo: false }],
    ["screen missing imageRef", { t: 1, kind: "screen" }],
    ["ask missing answer", { t: 1, kind: "ask", question: "q" }],
    // The source badges read `mode` directly. An unrecognised value would
    // reach them as neither of the two cases they know, so it is rejected at
    // the log boundary rather than rendered as a silent absence.
    ["ask with an unknown mode", { t: 1, kind: "ask", question: "q", answer: "a", mode: "all" }],
    [
      "ask with a non-string imageRef",
      { t: 1, kind: "ask", question: "q", answer: "a", imageRef: 7 },
    ],
    ["checklist missing status", { t: 1, kind: "checklist", itemId: "c1" }],
  ])("rejects %s", (_label, value) => {
    expect(isValidSessionEvent(value)).toBe(false);
  });

  it("accepts the 2026-09 ask fields when present and well-formed, and rejects malformed ones", () => {
    const base = { kind: "ask", t: 1, question: null, answer: "a" };
    expect(
      isValidSessionEvent({
        ...base,
        askId: "x",
        action: "assist-me",
        sources: { profile: true, transcript: "bounded", image: false },
        evidenceRef: "evidence/x.json",
      }),
    ).toBe(true);
    expect(isValidSessionEvent({ ...base, action: "recap" })).toBe(false);
    expect(isValidSessionEvent({ ...base, sources: { profile: "yes" } })).toBe(false);
    expect(isValidSessionEvent({ ...base, askId: 5 })).toBe(false);
  });
});

describe("parseEventLog", () => {
  it("returns no events for an empty string", () => {
    expect(parseEventLog("")).toEqual({ events: [], discardedTrailingBytes: 0 });
  });

  it("parses a single line with a trailing newline", () => {
    const result = parseEventLog(`${JSON.stringify(speech)}\n`);
    expect(result).toEqual({ events: [speech], discardedTrailingBytes: 0 });
  });

  it("parses a single line with no trailing newline as a complete event, not a torn one", () => {
    const result = parseEventLog(JSON.stringify(speech));
    expect(result).toEqual({ events: [speech], discardedTrailingBytes: 0 });
  });

  it("parses multiple lines in order", () => {
    const raw =
      [speech, screen, ask, checklist].map((event) => JSON.stringify(event)).join("\n") + "\n";
    const result = parseEventLog(raw);
    expect(result).toEqual({ events: [speech, screen, ask, checklist], discardedTrailingBytes: 0 });
  });

  it("tolerates stray blank lines", () => {
    const raw = `${JSON.stringify(speech)}\n\n${JSON.stringify(screen)}\n`;
    const result = parseEventLog(raw);
    expect(result).toEqual({ events: [speech, screen], discardedTrailingBytes: 0 });
  });

  it("recovers from a torn final line (invalid JSON, no trailing newline)", () => {
    const tornTail = `{"t":6,"kind":"spe`;
    const raw = `${JSON.stringify(speech)}\n${JSON.stringify(screen)}\n${tornTail}`;
    const result = parseEventLog(raw);
    expect(result.events).toEqual([speech, screen]);
    expect(result.discardedTrailingBytes).toBe(new TextEncoder().encode(tornTail).length);
    expect(result.discardedTrailingBytes).toBeGreaterThan(0);
  });

  it("recovers from a torn final line that is valid JSON but the wrong shape", () => {
    const tornTail = `{"t":6,"kind":"speech","speaker":"them"`; // missing "text", not closed
    const raw = `${JSON.stringify(speech)}\n${tornTail}`;
    const result = parseEventLog(raw);
    expect(result.events).toEqual([speech]);
    expect(result.discardedTrailingBytes).toBe(new TextEncoder().encode(tornTail).length);
  });

  it("throws on a corrupt line that is NOT the final line — that is deeper corruption, not a torn write", () => {
    const raw = `${JSON.stringify(speech)}\n{not json\n${JSON.stringify(screen)}\n`;
    expect(() => parseEventLog(raw)).toThrow(/corrupt JSON on line 2/);
  });

  // A known kind with a broken shape is corruption. (An unknown kind is a
  // newer writer's and is skipped — see "forward compatibility" below.)
  it("throws on a mid-file line with an invalid event shape", () => {
    const raw = `${JSON.stringify(speech)}\n${JSON.stringify({ t: 2, kind: "speech", speaker: "robot" })}\n${JSON.stringify(screen)}\n`;
    expect(() => parseEventLog(raw)).toThrow(/does not match a known SessionEvent shape/);
  });
});

describe("createEventLogWriter / readEventLog", () => {
  let dir: string;
  let filePath: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "overlay-core-event-log-"));
    filePath = join(dir, "nested", "events.jsonl");
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("reads an empty result for a file that does not exist yet, without throwing", async () => {
    const result = await readEventLog(filePath);
    expect(result).toEqual({ events: [], discardedTrailingBytes: 0 });
  });

  it("creates parent directories and appends one JSON object per line", async () => {
    const writer = createEventLogWriter(filePath);
    await writer.append(speech);
    await writer.append(screen);
    await writer.append(ask);

    const raw = await readFile(filePath, "utf8");
    expect(raw.split("\n").filter(Boolean)).toHaveLength(3);

    const result = await readEventLog(filePath);
    expect(result).toEqual({ events: [speech, screen, ask], discardedTrailingBytes: 0 });
  });

  it("round-trips a flagged echo event exactly (echo: true preserved, never dropped)", async () => {
    const writer = createEventLogWriter(filePath);
    await writer.append(flaggedSpeech);
    const result = await readEventLog(filePath);
    expect(result.events).toEqual([flaggedSpeech]);
  });

  it("a crash mid-write costs at most the last line — every earlier event survives a real truncation", async () => {
    const writer = createEventLogWriter(filePath);
    await writer.append(speech);
    await writer.append(screen);
    await writer.append(ask);
    await writer.append(checklist);

    const fullContent = await readFile(filePath, "utf8");
    const lastLine = `${JSON.stringify(checklist)}\n`;
    const offsetOfLastLine = fullContent.length - lastLine.length;
    // Truncate partway through the last line — simulating a crash mid-write,
    // never on a line boundary, so the recovery path is genuinely exercised.
    const truncateAt = offsetOfLastLine + Math.floor(lastLine.length / 2);
    expect(truncateAt).toBeGreaterThan(offsetOfLastLine);
    expect(truncateAt).toBeLessThan(fullContent.length);

    const handle = await open(filePath, "r+");
    try {
      await handle.truncate(truncateAt);
    } finally {
      await handle.close();
    }

    const truncatedRaw = await readFile(filePath, "utf8");
    expect(truncatedRaw.length).toBe(truncateAt);
    expect(truncatedRaw.endsWith("\n")).toBe(false);

    const result = await readEventLog(filePath);
    expect(result.events).toEqual([speech, screen, ask]);
    expect(result.discardedTrailingBytes).toBeGreaterThan(0);
  });

  it("a crash truncating exactly at a line boundary loses nothing at all", async () => {
    const writer = createEventLogWriter(filePath);
    await writer.append(speech);
    await writer.append(screen);

    const fullContent = await readFile(filePath, "utf8");
    const handle = await open(filePath, "r+");
    try {
      await handle.truncate(fullContent.length); // no-op truncate: exactly the current length
    } finally {
      await handle.close();
    }

    const result = await readEventLog(filePath);
    expect(result).toEqual({ events: [speech, screen], discardedTrailingBytes: 0 });
  });

  it("appends made after a successful read are visible on the next read (append-only, never rewritten)", async () => {
    const writer = createEventLogWriter(filePath);
    await writer.append(speech);
    expect((await readEventLog(filePath)).events).toEqual([speech]);

    await writer.append(screen);
    expect((await readEventLog(filePath)).events).toEqual([speech, screen]);
  });

  // Phase 7's own exit criterion, checked directly against the real,
  // on-disk JSONL line — not just against the in-memory event object. A
  // regression here (a future caller passing a data URI as `imageRef`
  // instead of a relative path) would inflate the raw line to thousands of
  // bytes; this test would catch that even if a naive `toEqual` on the
  // parsed object happened to still "look right".
  describe("screen events never carry base64 into the log (Phase 7 exit criterion)", () => {
    it("a real manual-screenshot ScreenEvent's raw JSONL line is a short relative path, never a data URI", async () => {
      const imageRef = buildScreenshotImageRef("screenshot-1700000000000-a1b2c3d4.png");
      expect(isPlausibleRelativeImageRef(imageRef)).toBe(true);

      const manualScreenshot: SessionEvent = { t: 1_700_000_000_000, kind: "screen", imageRef };
      const writer = createEventLogWriter(filePath);
      await writer.append(manualScreenshot);

      const rawLine = (await readFile(filePath, "utf8")).trimEnd();
      expect(rawLine).not.toContain("base64");
      expect(rawLine).not.toContain("data:image");
      expect(rawLine).not.toContain("data:");
      // A real PNG, even a tiny one, base64-encoded, runs to thousands of
      // characters — a relative path line stays well under 200.
      expect(rawLine.length).toBeLessThan(200);

      const parsed = JSON.parse(rawLine) as SessionEvent;
      expect(parsed).toEqual(manualScreenshot);
      if (parsed.kind === "screen") {
        expect(isPlausibleRelativeImageRef(parsed.imageRef)).toBe(true);
      }

      const result = await readEventLog(filePath);
      expect(result.events).toEqual([manualScreenshot]);
    });

    it("isValidSessionEvent does not itself reject a data-URI imageRef (the guard lives in the caller, per isPlausibleRelativeImageRef)", () => {
      // Documents the boundary precisely: `isValidSessionEvent` only checks
      // *shape* (imageRef is a string), not content — the "never base64"
      // guarantee is a producer-side discipline (screenshot-store.ts always
      // builds a relative ref) plus `isPlausibleRelativeImageRef`, not a
      // structural type-level impossibility. This test pins that boundary
      // so it is never silently assumed to be enforced one layer down.
      const wouldBeRejectedByThePolicy: Extract<SessionEvent, { kind: "screen" }> = {
        t: 1,
        kind: "screen",
        imageRef: "data:image/png;base64,iVBORw0KGgoAAAA=",
      };
      expect(isValidSessionEvent(wouldBeRejectedByThePolicy)).toBe(true);
      expect(isPlausibleRelativeImageRef(wouldBeRejectedByThePolicy.imageRef)).toBe(false);
    });
  });
});

describe("speech voiceId validation (ADR-0096)", () => {
  it("accepts a voiceId belonging to the event's speaker channel", () => {
    expect(
      isValidSessionEvent({
        t: 1,
        kind: "speech",
        speaker: "them",
        text: "hi",
        voiceId: "them:1",
      }),
    ).toBe(true);
    expect(
      isValidSessionEvent({ t: 1, kind: "speech", speaker: "me", text: "hi", voiceId: "me:12" }),
    ).toBe(true);
  });

  it.each([
    ["a zero voice number", "them:0"],
    ["a malformed voice id", "S1"],
    ["a numeric voice id", 123],
    ["a null voice id", null],
    ["a cross-channel voice id", "me:1"],
  ])("rejects %s on a them speech event", (_label, voiceId) => {
    expect(
      isValidSessionEvent({ t: 1, kind: "speech", speaker: "them", text: "hi", voiceId }),
    ).toBe(false);
  });
});

describe("durationMs validation", () => {
  it("accepts an optional finite durationMs on speech and rejects a non-numeric one", () => {
    expect(
      isValidSessionEvent({ t: 1, kind: "speech", speaker: "me", text: "hi", durationMs: 250 }),
    ).toBe(true);
    expect(isValidSessionEvent({ t: 1, kind: "speech", speaker: "me", text: "hi" })).toBe(true);
    expect(
      isValidSessionEvent({ t: 1, kind: "speech", speaker: "me", text: "hi", durationMs: "x" }),
    ).toBe(false);
  });
});

describe("ask model validation", () => {
  it("accepts a string requestedModelId on an ask and rejects other types", () => {
    const ask = { t: 1, kind: "ask", question: "q", answer: "a" };
    expect(
      isValidSessionEvent({
        ...ask,
        modelId: "gemini-3.5-flash-lite",
        requestedModelId: "gemini-3.8-flash",
      }),
    ).toBe(true);
    // `modelId` is not checked: an old log with an odd value keeps its row.
    expect(isValidSessionEvent({ ...ask, modelId: null })).toBe(true);
    expect(isValidSessionEvent({ ...ask, requestedModelId: null })).toBe(false);
  });
});

describe("explanation event validation", () => {
  it("accepts a well-formed explanation event and rejects a malformed one", () => {
    expect(
      isValidSessionEvent({
        kind: "explanation",
        t: 1,
        explanationId: "e1",
        parentAskId: "a1",
        text: "why",
        modelId: "m",
      }),
    ).toBe(true);
    expect(isValidSessionEvent({ kind: "explanation", t: 1, parentAskId: "a1", text: "why" })).toBe(
      false,
    );
  });
});

describe("recap event validation", () => {
  it("accepts a well-formed recap event and rejects one missing coverageEndMs", () => {
    expect(
      isValidSessionEvent({
        kind: "recap",
        t: 1,
        recapId: "r1",
        coverageStartMs: 0,
        coverageEndMs: 100,
        text: "## Summary\nx",
        modelId: "m",
        chunks: 1,
      }),
    ).toBe(true);
    expect(
      isValidSessionEvent({
        kind: "recap",
        t: 1,
        recapId: "r1",
        coverageStartMs: 0,
        text: "## Summary\nx",
        modelId: "m",
        chunks: 1,
      }),
    ).toBe(false);
  });
});

describe("gap events (ADR-0037)", () => {
  it("accepts a well-formed gap and rejects a malformed one", () => {
    const gap = { t: 1, kind: "gap", channel: "system", durationMs: 12_000, reason: "engine-down" };
    expect(isValidSessionEvent(gap)).toBe(true);
    expect(isValidSessionEvent({ ...gap, reason: "gremlins" })).toBe(false);
    expect(isValidSessionEvent({ ...gap, channel: "both" })).toBe(false);
    expect(isValidSessionEvent({ ...gap, durationMs: -1 })).toBe(false);
  });
});

describe("forward compatibility", () => {
  it("skips a well-formed event of a kind this version does not know, instead of calling the log corrupt", () => {
    const raw =
      [
        JSON.stringify({ t: 1, kind: "speech", speaker: "me", text: "hi" }),
        JSON.stringify({ t: 2, kind: "hologram", payload: 1 }),
        JSON.stringify({ t: 3, kind: "speech", speaker: "them", text: "hello" }),
      ].join("\n") + "\n";
    expect(parseEventLog(raw).events.map((e) => e.t)).toEqual([1, 3]);
  });
});
