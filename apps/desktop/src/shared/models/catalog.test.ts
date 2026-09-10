import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalogEntry, isRunnable, modelDownloadUrl, WHISPER_CATALOG } from "./catalog";

describe("WHISPER_CATALOG", () => {
  it("carries every field each entry needs, with no placeholder values", () => {
    expect(WHISPER_CATALOG.models.length).toBeGreaterThan(0);
    for (const entry of WHISPER_CATALOG.models) {
      expect(entry.file).toBe(`ggml-${entry.id}.bin`);
      expect(entry.bytes).toBeGreaterThan(0);
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(entry.languages.length).toBeGreaterThan(0);
      expect(entry.license.length).toBeGreaterThan(0);
      expect(entry.benchmark).toBeNull();
      expect(entry.accepts).toEqual(["text"]);
      expect(isRunnable(entry)).toBe(true);
    }
  });

  it("ships exactly the two entries the roadmap names, with their verified sizes", () => {
    expect(WHISPER_CATALOG.models.map((m) => m.id).sort()).toEqual(["large-v3-turbo", "small.en"]);
    expect(catalogEntry("small.en")?.bytes).toBe(487614201);
    expect(catalogEntry("large-v3-turbo")?.bytes).toBe(1624555275);
  });

  it("builds a URL against the pinned revision, never a branch", () => {
    const url = modelDownloadUrl(catalogEntry("small.en")!);
    expect(url).toBe(
      "https://huggingface.co/ggerganov/whisper.cpp/resolve/" +
        "5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.en.bin",
    );
    expect(url).not.toContain("/main/");
  });

  // The failure this design exists to prevent: two lists of checksums drifting apart.
  it("is the only place a model checksum is written down", () => {
    const script = readFileSync(
      join(__dirname, "../../../scripts/setup-local-runtimes.sh"),
      "utf8",
    );
    expect(script.length).toBeGreaterThan(0);
    expect(script).toContain("WHISPER_TAG");
    expect(script).not.toMatch(/model_sha256/);
    for (const entry of WHISPER_CATALOG.models) {
      expect(script).not.toContain(entry.sha256);
    }
  });
});
