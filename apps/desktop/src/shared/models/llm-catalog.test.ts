import { describe, expect, it } from "vitest";
import { WHISPER_CATALOG } from "./catalog";
import { isRunnable, LLM_CATALOG, llmCatalogEntry } from "./llm-catalog";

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
});
