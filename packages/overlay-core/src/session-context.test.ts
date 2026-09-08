import { describe, expect, it } from "vitest";
import {
  appendSessionEvent,
  createSessionContext,
  isAskEvent,
  isChecklistEvent,
  isScreenEvent,
  isSpeechEvent,
  type AskEvent,
  type ChecklistEvent,
  type ScreenEvent,
  type SessionEvent,
  type SpeechEvent,
} from "./session-context";

const speech: SpeechEvent = { t: 1, kind: "speech", speaker: "them", text: "hello" };
const screen: ScreenEvent = { t: 2, kind: "screen", imageRef: "shots/1.png" };
const ask: AskEvent = { t: 3, kind: "ask", question: "what?", answer: "this" };
const checklist: ChecklistEvent = { t: 4, kind: "checklist", itemId: "c1", status: "done" };
const allKinds: SessionEvent[] = [speech, screen, ask, checklist];

describe("type guards", () => {
  it("isSpeechEvent narrows only speech events", () => {
    expect(allKinds.filter(isSpeechEvent)).toEqual([speech]);
  });

  it("isScreenEvent narrows only screen events", () => {
    expect(allKinds.filter(isScreenEvent)).toEqual([screen]);
  });

  it("isAskEvent narrows only ask events", () => {
    expect(allKinds.filter(isAskEvent)).toEqual([ask]);
  });

  it("accepts question: null on an AskEvent — 'asked about the call', not a typed question", () => {
    const aboutTheCall: AskEvent = { t: 6, kind: "ask", question: null, answer: "nothing yet" };
    expect(isAskEvent(aboutTheCall)).toBe(true);
    expect(aboutTheCall.question).toBeNull();
  });

  it("isChecklistEvent narrows only checklist events", () => {
    expect(allKinds.filter(isChecklistEvent)).toEqual([checklist]);
  });
});

describe("SpeechEvent.echo", () => {
  it("is absent, not false, on an event never evaluated for echo", () => {
    expect(speech.echo).toBeUndefined();
  });

  it("can be set to true (flagged, never deleted, per D23)", () => {
    const flagged: SpeechEvent = { ...speech, echo: true };
    expect(flagged.echo).toBe(true);
    expect(flagged.text).toBe(speech.text);
  });
});

describe("createSessionContext", () => {
  it("starts with an empty, readonly events array", () => {
    const context = createSessionContext("s1", 1000);
    expect(context).toEqual({ sessionId: "s1", startedAt: 1000, events: [] });
  });
});

describe("appendSessionEvent", () => {
  it("returns a new context with the event appended", () => {
    const context = createSessionContext("s1", 1000);
    const next = appendSessionEvent(context, speech);
    expect(next.events).toEqual([speech]);
  });

  it("never mutates the context passed in", () => {
    const context = createSessionContext("s1", 1000);
    appendSessionEvent(context, speech);
    expect(context.events).toEqual([]);
  });

  it("preserves append order across multiple calls", () => {
    let context = createSessionContext("s1", 1000);
    context = appendSessionEvent(context, speech);
    context = appendSessionEvent(context, screen);
    context = appendSessionEvent(context, ask);
    expect(context.events).toEqual([speech, screen, ask]);
  });
});
