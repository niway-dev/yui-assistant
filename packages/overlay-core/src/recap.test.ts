import { describe, expect, it } from "vitest";
import type { TranscriptTurn } from "./bounded-transcript";
import {
  RECAP_INSTRUCTIONS,
  chunkTurns,
  latestRecap,
  latestRecapAt,
  recapLead,
  recapUserContent,
  renderChunk,
} from "./recap";

const turn = (i: number, text = `t${i}`): TranscriptTurn => ({
  speaker: i % 2 ? "me" : "them",
  text,
  startMs: i * 1000,
  endMs: i * 1000,
});

describe("recap helpers", () => {
  it("the instruction fixes the four sections", () => {
    for (const h of ["## Summary", "## Agreements", "## Open points", "## Next steps"])
      expect(RECAP_INSTRUCTIONS).toContain(h);
  });
  it("chunks turns chronologically under the char budget, never splitting a turn", () => {
    const turns = Array.from({ length: 6 }, (_, i) => turn(i, "x".repeat(40)));
    const chunks = chunkTurns(turns, 100);
    expect(chunks.map((c) => c.length)).toEqual([2, 2, 2]);
    expect(chunks.flat()).toEqual(turns);
    expect(chunkTurns([turn(0, "x".repeat(500))], 100)).toHaveLength(1); // an oversized single turn still ships
  });
  it("returns an empty array for no turns", () => {
    expect(chunkTurns([], 100)).toEqual([]);
  });
  it("keeps a turn in the current chunk when its rendered length lands exactly on the budget", () => {
    // Both turns render as "them: xxx" — 6 chars of prefix, 3 of text, plus
    // the trailing newline `chunkTurns` counts per line: a 10-char line each.
    // After the first turn, `size` is 10; the second turn's line brings it to
    // exactly 20, matching `maxChars`. `size + line > maxChars` is false at
    // the boundary, so the second turn must stay in the same chunk rather
    // than starting a new one.
    const turns = [turn(0, "xxx"), turn(2, "xxx")];
    const chunks = chunkTurns(turns, 20);
    expect(chunks).toEqual([turns]);
  });
  it("renders a chunk one line per turn and builds the user content", () => {
    expect(renderChunk([turn(0, "a"), turn(1, "b")])).toBe("them: a\nme: b");
    expect(recapUserContent(null, "them: a")).toBe(
      "## Previous recap\n(none)\n\n## New conversation\nthem: a",
    );
    expect(recapUserContent("## Summary\nS", "me: b")).toBe(
      "## Previous recap\n## Summary\nS\n\n## New conversation\nme: b",
    );
  });
  it("finds the latest recap by coverage end and extracts the lead", () => {
    const events = [
      {
        kind: "recap" as const,
        t: 5,
        recapId: "r1",
        coverageStartMs: 0,
        coverageEndMs: 4,
        text: "## Summary\nFirst.\n## Agreements\n- none",
        modelId: "m",
        chunks: 1,
      },
      {
        kind: "recap" as const,
        t: 9,
        recapId: "r2",
        coverageStartMs: 0,
        coverageEndMs: 8,
        text: "## Summary\nSecond.",
        modelId: "m",
        chunks: 1,
      },
    ];
    expect(latestRecap(events)?.recapId).toBe("r2");
    expect(latestRecap([])).toBeNull();
    expect(recapLead(events[0]!.text)).toBe("First.");
    expect(recapLead("no headings here")).toBe("no headings here");
  });

  it("latestRecapAt excludes any recap whose coverage ends after the cutoff", () => {
    const events = [
      {
        kind: "recap" as const,
        t: 5,
        recapId: "r1",
        coverageStartMs: 0,
        coverageEndMs: 4,
        text: "## Summary\nFirst.",
        modelId: "m",
        chunks: 1,
      },
      {
        kind: "recap" as const,
        t: 9,
        recapId: "r2",
        coverageStartMs: 0,
        coverageEndMs: 8,
        text: "## Summary\nSecond.",
        modelId: "m",
        chunks: 1,
      },
    ];
    // The newer recap's coverage ends after the cutoff — excluded, falls back to the older one.
    expect(latestRecapAt(events, 6)?.recapId).toBe("r1");
    // The newer recap's coverage ends exactly at the cutoff — inclusive.
    expect(latestRecapAt(events, 8)?.recapId).toBe("r2");
    // Both end after the cutoff — no qualifying recap at all.
    expect(latestRecapAt(events, 1)).toBeNull();
    // A `null` cutoff falls back to the latest recap outright.
    expect(latestRecapAt(events, null)?.recapId).toBe("r2");
    expect(latestRecapAt([], 100)).toBeNull();
  });
});
