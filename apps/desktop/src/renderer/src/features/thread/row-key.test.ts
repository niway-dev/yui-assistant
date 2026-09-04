import type { ThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { describe, expect, it } from "vitest";
import { rowKey } from "./row-key";

describe("rowKey", () => {
  it("keys a speech row on startedAt, not endedAt", () => {
    const row: ThreadRow = {
      kind: "speech",
      speaker: "them",
      text: "hello",
      startedAt: 100,
      endedAt: 400,
    };
    expect(rowKey(row)).toBe("speech-100");
  });

  it("keys a screen row on t", () => {
    const row: ThreadRow = { kind: "screen", imageRef: "screenshots/a.png", t: 200 };
    expect(rowKey(row)).toBe("screen-200");
  });

  it("keys an ask row on t", () => {
    const row: ThreadRow = { kind: "ask", question: "q", answer: "a", t: 300 };
    expect(rowKey(row)).toBe("ask-300");
  });

  it("keys a checklist row on t and itemId, so two items at the same timestamp stay distinct", () => {
    const a: ThreadRow = { kind: "checklist", itemId: "c1", status: "done", t: 400 };
    const b: ThreadRow = { kind: "checklist", itemId: "c2", status: "done", t: 400 };
    expect(rowKey(a)).toBe("checklist-400-c1");
    expect(rowKey(a)).not.toBe(rowKey(b));
  });

  it("is stable across two calls given an unchanged row (a merge extending endedAt/text does not change the key)", () => {
    const before: ThreadRow = {
      kind: "speech",
      speaker: "me",
      text: "hi",
      startedAt: 10,
      endedAt: 10,
    };
    const afterMerge: ThreadRow = { ...before, text: "hi there", endedAt: 50 };
    expect(rowKey(before)).toBe(rowKey(afterMerge));
  });
});
