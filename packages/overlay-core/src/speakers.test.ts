import { describe, expect, it } from "vitest";
import { isVoiceId, type SessionEvent, type SpeechEvent, type VoiceId } from "./session-context";
import {
  canonicalVoiceId,
  emptySessionSpeakers,
  formatSpeakerPromptLabel,
  formatSpeakerTextLabel,
  resolveSegmentVoiceId,
  resolveSessionSpeakers,
  speechSpeakerKey,
  voiceChannel,
  voiceNumber,
  type ResolvedVoice,
  type SessionSpeakers,
} from "./speakers";

function speech(partial: Partial<SpeechEvent> & Pick<SpeechEvent, "t" | "speaker">): SpeechEvent {
  return { kind: "speech", text: `turn ${partial.t}`, ...partial };
}

function withLabels(
  labels: SessionSpeakers["labels"],
  base: SessionSpeakers = emptySessionSpeakers(),
): SessionSpeakers {
  return { ...base, labels };
}

describe("isVoiceId", () => {
  it("accepts channel-prefixed positive safe integers", () => {
    expect(isVoiceId("me:1")).toBe(true);
    expect(isVoiceId("them:42")).toBe(true);
    expect(isVoiceId("them:9007199254740991")).toBe(true);
  });

  it.each([
    "them:0",
    "them:01",
    "me:",
    "them:-1",
    "them:1.5",
    "them:1e2",
    "them: 1",
    "S1",
    "ME:1",
    "them:9007199254740992",
  ])("rejects malformed string %j", (value) => {
    expect(isVoiceId(value)).toBe(false);
  });

  it.each([123, null, undefined, {}, [], true])("rejects non-string %p", (value) => {
    expect(isVoiceId(value)).toBe(false);
  });
});

describe("emptySessionSpeakers", () => {
  it("returns a fresh empty sidecar with not-started refinement", () => {
    const first = emptySessionSpeakers();
    expect(first).toEqual({
      version: 1,
      refined: {},
      overrides: {},
      merges: {},
      labels: {},
      refinement: { status: "not-started", coversParts: [], attempts: 0 },
    });
    const second = emptySessionSpeakers();
    first.labels["them:1"] = { name: "Ana" };
    expect(second.labels).toEqual({});
  });
});

describe("speechSpeakerKey", () => {
  it("joins the onset and speaker with a colon", () => {
    expect(speechSpeakerKey({ t: 1700, speaker: "them" })).toBe("1700:them");
    expect(speechSpeakerKey({ t: 42, speaker: "me" })).toBe("42:me");
  });
});

describe("voiceChannel / voiceNumber", () => {
  it("reads the channel and the 1-based number from a VoiceId", () => {
    expect(voiceChannel("me:1")).toBe("me");
    expect(voiceChannel("them:12")).toBe("them");
    expect(voiceNumber("me:1")).toBe(1);
    expect(voiceNumber("them:12")).toBe(12);
  });
});

describe("canonicalVoiceId", () => {
  it("returns the voice unchanged without merges", () => {
    expect(canonicalVoiceId("them:2", undefined)).toBe("them:2");
    expect(canonicalVoiceId("them:2", {})).toBe("them:2");
  });

  it("follows a transitive merge chain", () => {
    const merges: SessionSpeakers["merges"] = {
      "them:3": "them:2",
      "them:2": "them:1",
    };
    expect(canonicalVoiceId("them:3", merges)).toBe("them:1");
  });

  it("stops on a self-merge and on a merge cycle without looping", () => {
    expect(canonicalVoiceId("them:1", { "them:1": "them:1" })).toBe("them:1");
    const cycle: SessionSpeakers["merges"] = {
      "them:1": "them:2",
      "them:2": "them:1",
    };
    const result = canonicalVoiceId("them:1", cycle);
    expect(["them:1", "them:2"]).toContain(result);
  });

  it("stops before an invalid or cross-channel target", () => {
    expect(canonicalVoiceId("them:1", { "them:1": "bogus" as unknown as VoiceId })).toBe("them:1");
    expect(canonicalVoiceId("them:1", { "them:1": "me:2" })).toBe("them:1");
    expect(canonicalVoiceId("them:1", { "them:1": "them:2", "them:2": "me:1" })).toBe("them:2");
  });
});

describe("resolveSegmentVoiceId", () => {
  const event = speech({ t: 1, speaker: "them", voiceId: "them:4" });

  it("falls back to channel :1 when nothing attributes the segment", () => {
    const bare = speech({ t: 1, speaker: "them" });
    expect(resolveSegmentVoiceId(bare, undefined)).toBe("them:1");
    expect(resolveSegmentVoiceId(bare, emptySessionSpeakers())).toBe("them:1");
    expect(
      resolveSegmentVoiceId(bare, emptySessionSpeakers(), { allowChannelFallback: false }),
    ).toBeNull();
  });

  it("canonicalizes the channel fallback through merges", () => {
    const bare = speech({ t: 1, speaker: "them" });
    const speakers: SessionSpeakers = {
      ...emptySessionSpeakers(),
      merges: { "them:1": "them:5" },
    };
    expect(resolveSegmentVoiceId(bare, speakers)).toBe("them:5");
  });

  it("uses event.voiceId when no sidecar entry overrides it", () => {
    expect(
      resolveSegmentVoiceId(event, emptySessionSpeakers(), { allowChannelFallback: false }),
    ).toBe("them:4");
  });

  it("prefers overrides over refined over event.voiceId", () => {
    const speakers: SessionSpeakers = {
      ...emptySessionSpeakers(),
      refined: { "1:them": "them:2" },
      overrides: { "1:them": "them:3" },
    };
    expect(resolveSegmentVoiceId(event, speakers, { allowChannelFallback: false })).toBe("them:3");

    speakers.overrides = {};
    expect(resolveSegmentVoiceId(event, speakers, { allowChannelFallback: false })).toBe("them:2");

    speakers.refined = {};
    expect(resolveSegmentVoiceId(event, speakers, { allowChannelFallback: false })).toBe("them:4");
  });

  it("only looks up the key matching both t and speaker", () => {
    const speakers: SessionSpeakers = {
      ...emptySessionSpeakers(),
      overrides: { "1:me": "me:2", "2:them": "them:9" },
    };
    expect(resolveSegmentVoiceId(event, speakers, { allowChannelFallback: false })).toBe("them:4");
  });

  it("skips invalid and cross-channel sidecar entries and falls through", () => {
    const speakers: SessionSpeakers = {
      ...emptySessionSpeakers(),
      overrides: { "1:them": "them:0" },
      refined: { "1:them": "me:2" },
    };
    expect(resolveSegmentVoiceId(event, speakers, { allowChannelFallback: false })).toBe("them:4");

    const numeric: SessionSpeakers = {
      ...emptySessionSpeakers(),
      overrides: { "1:them": 123 as unknown as VoiceId },
    };
    expect(resolveSegmentVoiceId(event, numeric, { allowChannelFallback: false })).toBe("them:4");
  });

  it("ignores a cross-channel event.voiceId and falls back or returns null", () => {
    const bad = speech({
      t: 1,
      speaker: "them",
      voiceId: "me:1" as unknown as VoiceId,
    });
    expect(resolveSegmentVoiceId(bad, emptySessionSpeakers())).toBe("them:1");
    expect(
      resolveSegmentVoiceId(bad, emptySessionSpeakers(), { allowChannelFallback: false }),
    ).toBeNull();
  });

  it("canonicalizes the chosen voice through merges", () => {
    const speakers: SessionSpeakers = {
      ...emptySessionSpeakers(),
      overrides: { "1:them": "them:2" },
      merges: { "them:2": "them:1" },
    };
    expect(resolveSegmentVoiceId(event, speakers, { allowChannelFallback: false })).toBe("them:1");
  });
});

describe("resolveSessionSpeakers", () => {
  it("keeps legacy sessions on plain channel fallbacks without inventing numbered voices", () => {
    const events: SessionEvent[] = [
      speech({ t: 1, speaker: "them", text: "hello" }),
      speech({ t: 2, speaker: "me", text: "hi" }),
    ];
    const resolved = resolveSessionSpeakers(events, undefined);

    expect(resolved.voicesByChannel).toEqual({ me: [], them: [] });
    expect(resolved.byVoiceId.size).toBe(0);
    expect(resolved.voiceOf(events[0] as SpeechEvent)).toEqual({
      voiceId: "them:1",
      channel: "them",
      customName: null,
      speakerNumber: null,
      colorIndex: 0,
    });
    expect(resolved.voiceOf(events[1] as SpeechEvent)).toEqual({
      voiceId: "me:1",
      channel: "me",
      customName: null,
      speakerNumber: null,
      colorIndex: 0,
    });
    // Explicit live-caption resolution never invents a fallback voice.
    expect(resolved.resolveVoice("them", undefined)).toEqual({
      voiceId: null,
      channel: "them",
      customName: null,
      speakerNumber: null,
      colorIndex: 0,
    });
    expect(resolved.resolveVoice("them", "them:1")).toEqual({
      voiceId: "them:1",
      channel: "them",
      customName: null,
      speakerNumber: null,
      colorIndex: 0,
    });
  });

  it("keeps a single-voice channel plain and preserves its rename", () => {
    const speakers = withLabels({ "them:1": { name: "Ana" } });
    const explicit = speech({ t: 1, speaker: "them", voiceId: "them:1" });
    const unattributed = speech({ t: 2, speaker: "them" });
    const resolved = resolveSessionSpeakers([explicit, unattributed], speakers);

    expect(resolved.voicesByChannel).toEqual({ me: [], them: ["them:1"] });
    expect(resolved.byVoiceId.get("them:1")).toEqual({
      voiceId: "them:1",
      channel: "them",
      customName: "Ana",
      speakerNumber: null,
      colorIndex: 0,
    });
    expect(resolved.voiceOf(explicit)).toEqual(resolved.byVoiceId.get("them:1"));
    expect(resolved.voiceOf(unattributed)).toEqual(resolved.byVoiceId.get("them:1"));
  });

  it("numbers several voices on one channel and keeps numbering stable across renames", () => {
    const events = [
      speech({ t: 1, speaker: "them", voiceId: "them:1" }),
      speech({ t: 2, speaker: "them", voiceId: "them:2" }),
      speech({ t: 3, speaker: "them" }),
    ];

    const unnamed = resolveSessionSpeakers(events, emptySessionSpeakers());
    expect(unnamed.voicesByChannel.them).toEqual(["them:1", "them:2"]);
    expect(unnamed.voiceOf(events[0]!).speakerNumber).toBe(1);
    expect(unnamed.voiceOf(events[0]!).colorIndex).toBe(0);
    expect(unnamed.voiceOf(events[1]!).speakerNumber).toBe(2);
    expect(unnamed.voiceOf(events[1]!).colorIndex).toBe(1);

    // Renaming them:1 to Ana reserves slot 1, so them:2 stays Speaker 2.
    const renamed = resolveSessionSpeakers(events, withLabels({ "them:1": { name: "Ana" } }));
    expect(renamed.voiceOf(events[0]!)).toEqual({
      voiceId: "them:1",
      channel: "them",
      customName: "Ana",
      speakerNumber: null,
      colorIndex: 0,
    });
    expect(renamed.voiceOf(events[1]!)).toEqual({
      voiceId: "them:2",
      channel: "them",
      customName: null,
      speakerNumber: 2,
      colorIndex: 1,
    });
  });

  it("NEVER attributes an unattributed segment to :1 on a multi-voice channel", () => {
    const events = [
      speech({ t: 1, speaker: "them", voiceId: "them:1" }),
      speech({ t: 2, speaker: "them", voiceId: "them:2" }),
      speech({ t: 3, speaker: "them" }),
    ];
    const speakers = withLabels({ "them:1": { name: "Ana" } });
    const resolved = resolveSessionSpeakers(events, speakers);
    const unattributed = resolved.voiceOf(events[2]!);

    expect(unattributed).toEqual({
      voiceId: null,
      channel: "them",
      customName: null,
      speakerNumber: null,
      colorIndex: 0,
    });
    expect(unattributed.voiceId).not.toBe("them:1");
    expect(formatSpeakerTextLabel(unattributed)).toBe("Them");
    expect(formatSpeakerPromptLabel(unattributed)).toBe("them");
  });

  it("also refuses a fallback when an invalid or cross-channel override is the only attribution", () => {
    const events = [
      speech({ t: 1, speaker: "them", voiceId: "them:1" }),
      speech({ t: 2, speaker: "them", voiceId: "them:2" }),
      speech({ t: 3, speaker: "them" }),
    ];
    const speakers: SessionSpeakers = {
      ...emptySessionSpeakers(),
      overrides: { "3:them": "me:1" },
    };
    const resolved = resolveSessionSpeakers(events, speakers);
    expect(resolved.voiceOf(events[2]!).voiceId).toBeNull();
  });

  it("discovers voices assigned only through overrides or refined and orders them by first appearance", () => {
    const events = [
      speech({ t: 5, speaker: "them", voiceId: "them:2" }),
      speech({ t: 1, speaker: "them" }),
    ];
    const speakers: SessionSpeakers = {
      ...emptySessionSpeakers(),
      refined: { "1:them": "them:3" },
      overrides: { "5:them": "them:2" },
    };
    const resolved = resolveSessionSpeakers(events, speakers);

    expect(resolved.voicesByChannel.them).toEqual(["them:3", "them:2"]);
    expect(resolved.voiceOf(events[1]!).speakerNumber).toBe(1);
    expect(resolved.voiceOf(events[0]!).speakerNumber).toBe(2);
  });

  it("allocates call-wide, stable numbers across channels in first-appearance order", () => {
    const events: SessionEvent[] = [
      // Input order deliberately differs from time order.
      speech({ t: 10, speaker: "them", voiceId: "them:2" }),
      speech({ t: 2, speaker: "me", voiceId: "me:1" }),
      speech({ t: 3, speaker: "me", voiceId: "me:2" }),
      speech({ t: 1, speaker: "them", voiceId: "them:1" }),
      { t: 4, kind: "screen", imageRef: "shots/1.png" },
    ];
    const snapshot = [...events];
    const resolved = resolveSessionSpeakers(events, emptySessionSpeakers());

    // The input array is not mutated.
    expect(events).toEqual(snapshot);
    // Sorted: t1 them:1, t2 me:1, t3 me:2, t10 them:2.
    expect(resolved.voicesByChannel).toEqual({
      me: ["me:1", "me:2"],
      them: ["them:1", "them:2"],
    });
    const numbers = ["me:1", "me:2", "them:1", "them:2"].map(
      (id) => resolved.byVoiceId.get(id as VoiceId)?.speakerNumber,
    );
    expect(numbers).toEqual([2, 3, 1, 4]);
    expect([...resolved.byVoiceId.keys()]).toEqual(["them:1", "me:1", "me:2", "them:2"]);
  });

  it("does not spend a call-wide number on a single-voice channel", () => {
    const events = [
      speech({ t: 1, speaker: "them", voiceId: "them:1" }),
      speech({ t: 2, speaker: "them", voiceId: "them:2" }),
      speech({ t: 3, speaker: "me", voiceId: "me:1" }),
    ];
    const resolved = resolveSessionSpeakers(events, emptySessionSpeakers());
    expect(resolved.voiceOf(events[0]!).speakerNumber).toBe(1);
    expect(resolved.voiceOf(events[1]!).speakerNumber).toBe(2);
    expect(resolved.voiceOf(events[2]!).speakerNumber).toBeNull();
    expect(resolved.voiceOf(events[2]!).customName).toBeNull();
  });

  it("reserves numbers for named voices so later unnamed speakers do not shift", () => {
    const events = [
      speech({ t: 1, speaker: "them", voiceId: "them:1" }),
      speech({ t: 2, speaker: "them", voiceId: "them:2" }),
      speech({ t: 3, speaker: "them", voiceId: "them:3" }),
    ];
    const speakers = withLabels({
      "them:1": { name: "Ana" },
      "them:2": { name: "Carlos" },
    });
    const resolved = resolveSessionSpeakers(events, speakers);
    expect(resolved.voiceOf(events[0]!).speakerNumber).toBeNull();
    expect(resolved.voiceOf(events[0]!).customName).toBe("Ana");
    expect(resolved.voiceOf(events[1]!).speakerNumber).toBeNull();
    expect(resolved.voiceOf(events[1]!).customName).toBe("Carlos");
    expect(resolved.voiceOf(events[2]!)).toEqual({
      voiceId: "them:3",
      channel: "them",
      customName: null,
      speakerNumber: 3,
      colorIndex: 2,
    });
  });

  it("uses a label colorIndex when present, even zero, and otherwise derives it from the voice number", () => {
    const events = [
      speech({ t: 1, speaker: "them", voiceId: "them:1" }),
      speech({ t: 2, speaker: "them", voiceId: "them:5" }),
    ];
    const speakers = withLabels({
      "them:1": { name: "Ana", colorIndex: 0 },
      "them:5": { name: "Bea", colorIndex: 5 },
    });
    const resolved = resolveSessionSpeakers(events, speakers);
    expect(resolved.voiceOf(events[0]!).colorIndex).toBe(0);
    expect(resolved.voiceOf(events[1]!).colorIndex).toBe(5);

    const unlabeled = resolveSessionSpeakers(events, emptySessionSpeakers());
    expect(unlabeled.voiceOf(events[1]!).colorIndex).toBe(4);
  });

  it("folds merged voices before discovery so a merge does not create a second speaker", () => {
    const events = [
      speech({ t: 1, speaker: "them", voiceId: "them:1" }),
      speech({ t: 2, speaker: "them", voiceId: "them:2" }),
      speech({ t: 3, speaker: "them", voiceId: "them:3" }),
    ];
    const speakers: SessionSpeakers = {
      ...emptySessionSpeakers(),
      merges: { "them:2": "them:1", "them:3": "them:1" },
      labels: { "them:1": { name: "Ana" } },
    };
    const resolved = resolveSessionSpeakers(events, speakers);

    expect(resolved.voicesByChannel.them).toEqual(["them:1"]);
    expect(resolved.byVoiceId.size).toBe(1);
    for (const event of events) {
      expect(resolved.voiceOf(event)).toEqual({
        voiceId: "them:1",
        channel: "them",
        customName: "Ana",
        speakerNumber: null,
        colorIndex: 0,
      });
    }
  });

  it("ignores cross-channel merge hops", () => {
    const events = [speech({ t: 1, speaker: "them", voiceId: "them:1" })];
    const speakers: SessionSpeakers = {
      ...emptySessionSpeakers(),
      merges: { "them:1": "me:1" },
    };
    const resolved = resolveSessionSpeakers(events, speakers);
    expect(resolved.voicesByChannel.them).toEqual(["them:1"]);
    expect(resolved.voiceOf(events[0]!).voiceId).toBe("them:1");
  });

  it("excludes echo events from discovery and gives them a speakerNumber of null", () => {
    const events: SessionEvent[] = [
      speech({ t: 1, speaker: "them", voiceId: "them:1" }),
      speech({ t: 2, speaker: "them", voiceId: "them:2" }),
      speech({ t: 3, speaker: "them", voiceId: "them:1", echo: true }),
      speech({ t: 4, speaker: "me", voiceId: "me:1", echo: true }),
    ];
    const resolved = resolveSessionSpeakers(events, emptySessionSpeakers());

    expect(resolved.voicesByChannel).toEqual({ me: [], them: ["them:1", "them:2"] });
    const echoThem = resolved.voiceOf(events[2] as SpeechEvent);
    expect(echoThem).toEqual({
      voiceId: "them:1",
      channel: "them",
      customName: null,
      speakerNumber: null,
      colorIndex: 0,
    });
    // The non-echo them:1 keeps its numbered identity.
    expect(resolved.voiceOf(events[0] as SpeechEvent).speakerNumber).toBe(1);

    const echoMe = resolved.voiceOf(events[3] as SpeechEvent);
    expect(echoMe.speakerNumber).toBeNull();
    expect(echoMe.channel).toBe("me");
  });

  it("keeps an unattributed echo event on a multi-voice channel unknown", () => {
    const events = [
      speech({ t: 1, speaker: "them", voiceId: "them:1" }),
      speech({ t: 2, speaker: "them", voiceId: "them:2" }),
      speech({ t: 3, speaker: "them", echo: true }),
    ];
    const resolved = resolveSessionSpeakers(events, emptySessionSpeakers());
    expect(resolved.voiceOf(events[2]!).voiceId).toBeNull();
    expect(resolved.voiceOf(events[2]!).customName).toBeNull();
  });

  it("treats blank or corrupt label entries as unnamed", () => {
    const events = [
      speech({ t: 1, speaker: "them", voiceId: "them:1" }),
      speech({ t: 2, speaker: "them", voiceId: "them:2" }),
    ];
    const speakers = withLabels({
      "them:1": { name: "   " },
      "them:2": { name: 42 as unknown as string },
    });
    const resolved = resolveSessionSpeakers(events, speakers);
    expect(resolved.voiceOf(events[0]!).customName).toBeNull();
    expect(resolved.voiceOf(events[0]!).speakerNumber).toBe(1);
    expect(resolved.voiceOf(events[1]!).customName).toBeNull();
    expect(resolved.voiceOf(events[1]!).speakerNumber).toBe(2);
  });
});

describe("resolveVoice", () => {
  const events = [
    speech({ t: 1, speaker: "them", voiceId: "them:1" }),
    speech({ t: 2, speaker: "them", voiceId: "them:2" }),
  ];
  const speakers = withLabels({
    "them:1": { name: "Ana" },
    "them:2": { name: "Carlos", colorIndex: 4 },
  });

  it("returns the discovered voice for a valid same-channel VoiceId", () => {
    const resolved = resolveSessionSpeakers(events, speakers);
    expect(resolved.resolveVoice("them", "them:2")).toEqual({
      voiceId: "them:2",
      channel: "them",
      customName: "Carlos",
      speakerNumber: null,
      colorIndex: 4,
    });
  });

  it("synthesizes an undiscovered valid voice from labels with speakerNumber null", () => {
    const resolved = resolveSessionSpeakers(events, speakers);
    expect(resolved.resolveVoice("them", "them:9")).toEqual({
      voiceId: "them:9",
      channel: "them",
      customName: null,
      speakerNumber: null,
      colorIndex: 8,
    });
    const labeled = resolveSessionSpeakers(
      events,
      withLabels({ "them:9": { name: "Dana", colorIndex: 3 } }),
    );
    expect(labeled.resolveVoice("them", "them:9")).toEqual({
      voiceId: "them:9",
      channel: "them",
      customName: "Dana",
      speakerNumber: null,
      colorIndex: 3,
    });
  });

  it("canonicalizes a merged VoiceId before lookup", () => {
    const merged: SessionSpeakers = {
      ...emptySessionSpeakers(),
      merges: { "them:9": "them:2" },
      labels: { "them:1": { name: "Ana" }, "them:2": { name: "Carlos" } },
    };
    const resolved = resolveSessionSpeakers(events, merged);
    expect(resolved.resolveVoice("them", "them:9").voiceId).toBe("them:2");
    expect(resolved.resolveVoice("them", "them:9").customName).toBe("Carlos");
  });

  it("NEVER falls back to :1 for an absent, invalid or cross-channel voiceId", () => {
    const resolved = resolveSessionSpeakers(events, withLabels({ "them:1": { name: "Ana" } }));
    const unknown: ResolvedVoice = {
      voiceId: null,
      channel: "them",
      customName: null,
      speakerNumber: null,
      colorIndex: 0,
    };
    expect(resolved.resolveVoice("them", null)).toEqual(unknown);
    expect(resolved.resolveVoice("them", undefined)).toEqual(unknown);
    expect(resolved.resolveVoice("them", "S1" as unknown as VoiceId)).toEqual(unknown);
    expect(resolved.resolveVoice("them", "them:0" as unknown as VoiceId)).toEqual(unknown);
    expect(resolved.resolveVoice("them", "me:1")).toEqual(unknown);
    expect(resolved.resolveVoice("me", "them:1")).toEqual({
      ...unknown,
      channel: "me",
    });
  });
});

describe("formatSpeakerPromptLabel", () => {
  const voice = (partial: Partial<ResolvedVoice>): ResolvedVoice => ({
    voiceId: "them:1",
    channel: "them",
    customName: null,
    speakerNumber: null,
    colorIndex: 0,
    ...partial,
  });

  it("formats custom names, numbered voices and plain channels", () => {
    expect(formatSpeakerPromptLabel(voice({ customName: "Ana" }))).toBe("them (Ana)");
    expect(formatSpeakerPromptLabel(voice({ speakerNumber: 2 }))).toBe("them (Speaker 2)");
    expect(formatSpeakerPromptLabel(voice({ channel: "me", speakerNumber: 3 }))).toBe(
      "me (Speaker 3)",
    );
    expect(formatSpeakerPromptLabel(voice({}))).toBe("them");
    expect(formatSpeakerPromptLabel(voice({ channel: "me" }))).toBe("me");
    expect(
      formatSpeakerPromptLabel(
        voice({ voiceId: null, customName: null, speakerNumber: null, colorIndex: 0 }),
      ),
    ).toBe("them");
  });
});

describe("formatSpeakerTextLabel", () => {
  const voice = (partial: Partial<ResolvedVoice>): ResolvedVoice => ({
    voiceId: "them:1",
    channel: "them",
    customName: null,
    speakerNumber: null,
    colorIndex: 0,
    ...partial,
  });

  it("uses the default English copy", () => {
    expect(formatSpeakerTextLabel(voice({ customName: "Ana" }))).toBe("Ana");
    expect(formatSpeakerTextLabel(voice({ speakerNumber: 2 }))).toBe("Speaker 2");
    expect(formatSpeakerTextLabel(voice({}))).toBe("Them");
    expect(formatSpeakerTextLabel(voice({ channel: "me" }))).toBe("Me");
    expect(formatSpeakerTextLabel(voice({ voiceId: null }))).toBe("Them");
  });

  it("accepts localized copy", () => {
    const copy = { me: "Yo", them: "Otros", numbered: (n: number) => `Persona ${n}` };
    expect(formatSpeakerTextLabel(voice({ customName: "Ana" }), copy)).toBe("Ana");
    expect(formatSpeakerTextLabel(voice({ speakerNumber: 2 }), copy)).toBe("Persona 2");
    expect(formatSpeakerTextLabel(voice({ channel: "me" }), copy)).toBe("Yo");
    expect(formatSpeakerTextLabel(voice({}), copy)).toBe("Otros");
  });

  it("prefers the custom name over a speaker number", () => {
    expect(formatSpeakerTextLabel(voice({ customName: "Ana", speakerNumber: 2 }))).toBe("Ana");
    expect(formatSpeakerPromptLabel(voice({ customName: "Ana", speakerNumber: 2 }))).toBe(
      "them (Ana)",
    );
  });
});
