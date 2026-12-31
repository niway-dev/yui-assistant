import { describe, expect, it } from "vitest";
import {
  buildMapRecapPrompt,
  buildRecapMarkers,
  buildRecapSegments,
  buildReduceRecapPrompt,
  buildSingleRecapPrompt,
  CALL_RECAP_INSTRUCTIONS,
  CallRecapFileSchema,
  estimateTokens,
  extractJsonObject,
  formatRecapLine,
  groupWindowsByHour,
  parseRecapReply,
  planRecap,
  planRecapWindows,
  RECAP_LOCAL_WINDOW_MAX_TOKENS,
  RECAP_WINDOW_MS,
  RECAP_WINDOW_OVERLAP_MS,
  type RecapContext,
  type RecapSegment,
} from "./call-recap";
import type { SessionEvent, VoiceId } from "./session-context";
import { emptySessionSpeakers, type SessionSpeakers } from "./speakers";

const MIN = 60_000;
const T0 = 1_760_000_000_000;

function speech(t: number, speaker: "me" | "them", text: string, echo = false): SessionEvent {
  return { t, kind: "speech", speaker, text, ...(echo ? { echo: true as const } : {}) };
}

function voiced(t: number, speaker: "me" | "them", text: string, voiceId: VoiceId): SessionEvent {
  return { t, kind: "speech", speaker, text, voiceId };
}

function speakersWith(partial: Partial<SessionSpeakers> = {}): SessionSpeakers {
  return { ...emptySessionSpeakers(), ...partial };
}

/** One segment every `everyMs` for `spanMs`, each line `words` words long. */
function steadySegments(spanMs: number, everyMs: number, words = 12): RecapSegment[] {
  const events: SessionEvent[] = [];
  for (let t = 0; t <= spanMs; t += everyMs) {
    events.push(speech(T0 + t, t % (2 * everyMs) === 0 ? "me" : "them", "word ".repeat(words)));
  }
  return buildRecapSegments(events);
}

describe("model input: numbered lines the model can cite", () => {
  it("numbers speech from 1 in time order, whatever order the log has it in", () => {
    const segments = buildRecapSegments([
      speech(T0 + 2_000, "them", "second"),
      speech(T0 + 1_000, "me", "first"),
    ]);
    expect(segments.map(formatRecapLine)).toEqual(["[1] ME: first", "[2] THEM: second"]);
    expect(segments.map((s) => s.key)).toEqual([`${T0 + 1_000}:me`, `${T0 + 2_000}:them`]);
  });

  it("sends the person's correction instead of what the transcriber wrote", () => {
    const segments = buildRecapSegments([speech(T0, "them", "the rate holes")], {
      [`${T0}:them`]: "the rate holds",
    });
    expect(formatRecapLine(segments[0]!)).toBe("[1] THEM: the rate holds");
  });

  it("leaves echo-flagged mic turns out so the other side is not quoted as ME", () => {
    const segments = buildRecapSegments([
      speech(T0, "them", "we sign on Friday"),
      speech(T0 + 100, "me", "we sign on Friday", true),
    ]);
    expect(segments).toHaveLength(1);
    expect(segments[0]!.speaker).toBe("them");
  });

  it("drops a segment an edit emptied, without leaving a hole in the numbering", () => {
    const segments = buildRecapSegments([speech(T0, "me", "uh"), speech(T0 + 1, "them", "hello")], {
      [`${T0}:me`]: "  ",
    });
    expect(segments.map((s) => [s.id, s.text])).toEqual([[1, "hello"]]);
  });

  it("puts checklist, questions and notes in the single-call prompt", () => {
    const events: SessionEvent[] = [
      speech(T0, "them", "price is fixed"),
      { t: T0 + 5, kind: "ask", question: "What is the term?", answer: "Two years." },
      {
        t: T0 + 9,
        kind: "ask",
        question: null,
        answer: "",
        outcome: { kind: "error", phase: "answer", message: "x" },
      },
    ];
    const markers = buildRecapMarkers(events);
    expect(markers.map((m) => [m.id, m.key, m.answered])).toEqual([
      [1, String(T0 + 5), true],
      [2, String(T0 + 9), false],
    ]);
    const prompt = buildSingleRecapPrompt(buildRecapSegments(events), {
      checklist: [
        { text: "Confirm price", done: true },
        { text: "Ask about SLA", done: false },
      ],
      notes: [{ name: "acme.md", content: "Acme renews in March." }],
      markers,
    });
    expect(prompt).toContain("- [x] Confirm price");
    expect(prompt).toContain("- [ ] Ask about SLA");
    expect(prompt).toContain("[Q1] What is the term? — answered");
    expect(prompt).toContain("[Q2] (asked about the call, no typed question) — not answered");
    expect(prompt).toContain("Acme renews in March.");
    expect(prompt).toContain("## Transcript\n[1] THEM: price is fixed");
  });

  it("keeps notes out of a map step, where the window budget is tight", () => {
    const segments = buildRecapSegments([speech(T0, "me", "hi")]);
    const context: RecapContext = {
      checklist: [],
      notes: [{ name: "n.md", content: "SECRET NOTE" }],
      markers: [],
    };
    expect(buildMapRecapPrompt(segments, 0, 3, context)).not.toContain("SECRET NOTE");
    expect(buildMapRecapPrompt(segments, 0, 3, context)).toContain("stretch 1 of 3");
    expect(buildReduceRecapPrompt(["{}"], context)).toContain("SECRET NOTE");
  });

  it("estimates tokens as characters / 4", () => {
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
  });
});

describe("speaker labels in recap segments", () => {
  it("labels named, numbered and unattributed voices for the transcript prompt", () => {
    const speakers = speakersWith({ labels: { "them:1": { name: "Ana" } } });
    const segments = buildRecapSegments(
      [
        voiced(T0, "them", "hello", "them:1"),
        voiced(T0 + 1, "them", "hi", "them:2"),
        voiced(T0 + 2, "them", "unknown speaker", "them:1"),
        { t: T0 + 3, kind: "speech", speaker: "them", text: "unattributed" },
      ],
      {},
      speakers,
    );
    expect(segments.map((segment) => segment.speakerLabel)).toEqual([
      "Ana",
      "THEM · Speaker 2",
      "Ana",
      "THEM",
    ]);
    expect(segments.map(formatRecapLine)).toEqual([
      "[1] Ana: hello",
      "[2] THEM · Speaker 2: hi",
      "[3] Ana: unknown speaker",
      "[4] THEM: unattributed",
    ]);
  });

  it("resolves voices over raw events before filtering empty edits", () => {
    const events = [voiced(T0, "them", "uh", "them:1"), voiced(T0 + 1, "them", "hello", "them:2")];
    const segments = buildRecapSegments(events, { [`${T0}:them`]: "   " }, emptySessionSpeakers());
    expect(segments).toHaveLength(1);
    expect(segments[0]!.speakerLabel).toBe("THEM · Speaker 2");
    expect(formatRecapLine(segments[0]!)).toBe("[1] THEM · Speaker 2: hello");
  });

  it("keeps legacy ME/THEM labels when speakers are omitted and events carry no voiceId", () => {
    const segments = buildRecapSegments([speech(T0, "me", "hi"), speech(T0 + 1, "them", "yo")]);
    expect(segments.map((segment) => segment.speakerLabel)).toEqual(["ME", "THEM"]);
    expect(segments.map(formatRecapLine)).toEqual(["[1] ME: hi", "[2] THEM: yo"]);
  });
});

describe("pipeline by size", () => {
  it("sends a short call in one model call", () => {
    const segments = steadySegments(10 * MIN, 30_000);
    expect(planRecap(segments, { local: false }).kind).toBe("single");
  });

  it("map-reduces a call over the single-call budget", () => {
    const segments = steadySegments(60 * MIN, 10_000);
    const plan = planRecap(segments, { local: false });
    expect(plan.kind).toBe("map-reduce");
    if (plan.kind === "map-reduce") expect(plan.levels).toBe(1);
  });

  it("caps a local model's single call and windows at 3k tokens", () => {
    // ~3.5k tokens: one call on a cloud model, map-reduce on a local one.
    const segments = steadySegments(20 * MIN, 5_000, 10);
    const total = segments.reduce((sum, s) => sum + estimateTokens(formatRecapLine(s)) + 1, 0);
    expect(total).toBeGreaterThan(RECAP_LOCAL_WINDOW_MAX_TOKENS);
    expect(total).toBeLessThan(4_000);
    expect(planRecap(segments, { local: false }).kind).toBe("single");
    const local = planRecap(steadySegments(60 * MIN, 2_000, 10), { local: true });
    expect(local.kind).toBe("map-reduce");
    if (local.kind === "map-reduce") {
      for (const window of local.windows) {
        const tokens = window.segments.reduce(
          (sum, s) => sum + estimateTokens(formatRecapLine(s)) + 1,
          0,
        );
        expect(tokens).toBeLessThanOrEqual(RECAP_LOCAL_WINDOW_MAX_TOKENS);
      }
    }
  });

  it("reduces in two levels above 4 h", () => {
    const plan = planRecap(steadySegments(5 * 60 * MIN, 20_000), { local: false });
    expect(plan.kind === "map-reduce" && plan.levels).toBe(2);
  });

  it("windows are 15 min long and overlap by 2 min, so a boundary point is whole in one", () => {
    const segments = steadySegments(40 * MIN, MIN);
    const windows = planRecapWindows(segments, {
      windowMs: RECAP_WINDOW_MS,
      overlapMs: RECAP_WINDOW_OVERLAP_MS,
      maxWindowTokens: Number.POSITIVE_INFINITY,
    });
    expect(windows.map((w) => (w.startT - T0) / MIN)).toEqual([0, 13, 26]);
    // Minutes 13 and 14 sit in the first and the second window.
    const firstIds = windows[0]!.segments.map((s) => s.id);
    const secondIds = windows[1]!.segments.map((s) => s.id);
    expect(firstIds.filter((id) => secondIds.includes(id))).toEqual([14, 15]);
    // Every segment is in some window.
    const covered = new Set(windows.flatMap((w) => w.segments.map((s) => s.id)));
    expect(covered.size).toBe(segments.length);
  });

  it("skips a long silence instead of emitting empty windows across it", () => {
    const segments = buildRecapSegments([
      speech(T0, "me", "before"),
      speech(T0 + 90 * MIN, "them", "after"),
    ]);
    const windows = planRecapWindows(segments, {
      windowMs: RECAP_WINDOW_MS,
      overlapMs: RECAP_WINDOW_OVERLAP_MS,
      maxWindowTokens: Number.POSITIVE_INFINITY,
    });
    expect(windows.map((w) => w.segments.map((s) => s.text))).toEqual([["before"], ["after"]]);
  });

  it("groups windows by the hour they start in", () => {
    const groups = groupWindowsByHour(
      [{ startT: T0 }, { startT: T0 + 50 * MIN }, { startT: T0 + 61 * MIN }],
      T0,
    );
    expect(groups.map((g) => g.length)).toEqual([2, 1]);
  });
});

describe("parsing the model's reply", () => {
  const valid = {
    summary: "They agreed on a two-year term.",
    decisions: [{ text: "Two-year term", evidence: [1, 2] }],
    open_items: [{ text: "SLA", owner: "them", evidence: [3] }],
    action_items: [{ text: "Send contract", owner: "me", due: "Friday", evidence: [2] }],
    questions_asked_to_yui: [{ marker_id: 1, question: "Term?", answered: true }],
    checklist: [{ item: "Confirm price", status: "done", evidence: [1] }],
  };

  it("accepts the spec's shape, with prose or code fences around it", () => {
    const parsed = parseRecapReply(`Here you go:\n\`\`\`json\n${JSON.stringify(valid)}\n\`\`\``, 3);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.body.decisions[0]!.evidence).toEqual([1, 2]);
      expect(parsed.body.action_items[0]).toEqual({
        text: "Send contract",
        owner: "me",
        due: "Friday",
        evidence: [2],
      });
      expect(parsed.droppedEvidence).toBe(0);
    }
  });

  it("drops evidence ids outside 1..segmentKeys.length and counts them", () => {
    const parsed = parseRecapReply(
      JSON.stringify({
        ...valid,
        decisions: [{ text: "Two-year term", evidence: [0, 2, 2, 9, 1.5, "1"] }],
      }),
      3,
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      // "1" is a number the model wrote as a string: kept.
      expect(parsed.body.decisions[0]!.evidence).toEqual([2, 1]);
      expect(parsed.droppedEvidence).toBe(3);
    }
  });

  it("keeps a point whose only evidence was invalid, so it shows without a chip", () => {
    const parsed = parseRecapReply(
      JSON.stringify({ ...valid, decisions: [{ text: "x", evidence: [42] }] }),
      3,
    );
    expect(parsed.ok && parsed.body.decisions).toEqual([{ text: "x", evidence: [] }]);
  });

  it("fills sections a model left out and drops null owners", () => {
    const parsed = parseRecapReply(
      JSON.stringify({ summary: "s", open_items: [{ text: "t", owner: null, evidence: [1] }] }),
      1,
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.body.decisions).toEqual([]);
      expect(parsed.body.open_items).toEqual([{ text: "t", evidence: [1] }]);
    }
  });

  it("round-trips owner_label into ownerLabel and drops blank labels", () => {
    const parsed = parseRecapReply(
      JSON.stringify({
        summary: "s",
        open_items: [
          { text: "t", owner: "them", owner_label: " Ana ", evidence: [1] },
          { text: "u", owner_label: "   ", evidence: [1] },
        ],
        action_items: [{ text: "v", owner_label: "Bob", evidence: [1] }],
      }),
      1,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.body.open_items).toEqual([
      { text: "t", owner: "them", ownerLabel: "Ana", evidence: [1] },
      { text: "u", evidence: [1] },
    ]);
    expect(parsed.body.action_items).toEqual([{ text: "v", ownerLabel: "Bob", evidence: [1] }]);
    const file = CallRecapFileSchema.parse({
      version: 1,
      createdAt: 1,
      engine: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "qwen" },
      coversParts: [0],
      segmentKeys: [`${T0}:them`],
      body: parsed.body,
    });
    expect(file.body).toEqual(parsed.body);
  });

  it("tells the model about owner_label", () => {
    expect(CALL_RECAP_INSTRUCTIONS).toContain("owner_label");
  });

  it("says what is wrong when the JSON does not match the shape", () => {
    const parsed = parseRecapReply(JSON.stringify({ summary: 3 }), 1);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain("summary");
  });

  it("rejects a reply with no JSON at all", () => {
    expect(parseRecapReply("I cannot do that.", 1).ok).toBe(false);
    expect(extractJsonObject("no braces")).toBeNull();
  });
});

describe("the stored file schema", () => {
  it("reads an older file without markerKeys as having none", () => {
    const parsed = CallRecapFileSchema.parse({
      version: 1,
      createdAt: 1,
      engine: { tier: "LOCAL", vendor: "LLAMA_CPP", modelId: "qwen" },
      coversParts: [0],
      segmentKeys: ["1:me"],
      body: { unstructured: "text" },
    });
    expect(parsed.markerKeys).toEqual([]);
  });
});
