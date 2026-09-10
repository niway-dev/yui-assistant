import { describe, expect, it } from "vitest";
import { WHISPER_CATALOG } from "./catalog";
import { assertLlmCatalogEntry, isRunnable, LLM_CATALOG, llmCatalogEntry } from "./llm-catalog";

describe("LLM_CATALOG", () => {
  it("carries every field each entry needs, verified or not", () => {
    expect(LLM_CATALOG.models.length).toBeGreaterThan(0);
    for (const entry of LLM_CATALOG.models) {
      expect(entry.id.length).toBeGreaterThan(0);
      expect(entry.file.length).toBeGreaterThan(0);
      expect(entry.languages.length).toBeGreaterThan(0);
      expect(entry.runtime.length).toBeGreaterThan(0);
      expect(entry.license.length).toBeGreaterThan(0);
      expect(entry.accepts.length).toBeGreaterThan(0);
    }
  });

  it("ships entries that are honest about not being measured yet", () => {
    for (const entry of LLM_CATALOG.models) {
      expect(entry.accepts).toContain("text");
      if (!entry.verified) {
        // The point of the flag: an unmeasured entry carries no number at all,
        // rather than a plausible one nobody checked.
        expect(entry).not.toHaveProperty("bytes");
        expect(entry).not.toHaveProperty("sha256");
      }
    }
  });

  it("refuses to call an unverified entry runnable", () => {
    const pending = LLM_CATALOG.models.find((m) => !m.verified);
    expect(pending, "this test is pointless once every entry is measured").toBeDefined();
    expect(isRunnable(pending!)).toBe(false);
  });

  it("keeps every Whisper entry verified — those numbers were measured", () => {
    for (const entry of WHISPER_CATALOG.models) expect(isRunnable(entry)).toBe(true);
  });

  it("looks entries up by id, and reports a missing id as null", () => {
    const first = LLM_CATALOG.models[0]!;
    expect(llmCatalogEntry(first.id)).toEqual(first);
    expect(llmCatalogEntry("not-a-real-model-id")).toBeNull();
  });

  // M3 (final-review.md): the smuggle guard is exercised only against the
  // real, shipped llm-catalog.json above ("ships entries that are honest
  // about not being measured yet") — which never carries the smuggled
  // fields to begin with, so a mutation deleting either throw stayed
  // invisible against it (the whole suite stayed green). This tests the
  // guard directly instead, against a hand-built entry that smuggles each
  // field in turn.
  describe("assertLlmCatalogEntry — the verified:false smuggle guard", () => {
    const pending = LLM_CATALOG.models.find((m) => !m.verified);
    if (!pending) throw new Error("test setup: needs an unverified entry to mutate");

    it("throws when an unverified entry carries bytes", () => {
      expect(() => assertLlmCatalogEntry({ ...pending, bytes: 123_456 }, 0)).toThrow(
        /unverified but carries "bytes"/,
      );
    });

    it("throws when an unverified entry carries sha256", () => {
      expect(() => assertLlmCatalogEntry({ ...pending, sha256: "a".repeat(64) }, 0)).toThrow(
        /unverified but carries "sha256"/,
      );
    });

    it("does not throw for the same entry with neither field smuggled in", () => {
      expect(() => assertLlmCatalogEntry({ ...pending }, 0)).not.toThrow();
    });
  });
});
