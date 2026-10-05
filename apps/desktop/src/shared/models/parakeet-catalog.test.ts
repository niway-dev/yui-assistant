import { describe, expect, it } from "vitest";
import {
  assertParakeetCatalog,
  PARAKEET_CATALOG,
  parakeetFileDownloadUrl,
  parakeetTotalBytes,
} from "./parakeet-catalog";

describe("PARAKEET_CATALOG", () => {
  it("lists the four files sherpa-onnx loads, each with a measured size and digest", () => {
    expect(PARAKEET_CATALOG.files.map((f) => f.file)).toEqual([
      "encoder.int8.onnx",
      "decoder.int8.onnx",
      "joiner.int8.onnx",
      "tokens.txt",
    ]);
    for (const file of PARAKEET_CATALOG.files) {
      expect(file.bytes).toBeGreaterThan(0);
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("sums the files for the size a person agrees to download", () => {
    expect(parakeetTotalBytes(PARAKEET_CATALOG)).toBe(670_478_772);
  });

  it("pins every URL to the catalog's revision rather than a moving branch", () => {
    const url = parakeetFileDownloadUrl(PARAKEET_CATALOG, "tokens.txt");
    expect(url).toBe(
      `https://huggingface.co/${PARAKEET_CATALOG.source.repository}/resolve/${PARAKEET_CATALOG.source.revision}/tokens.txt`,
    );
    expect(url).not.toContain("/main/");
  });
});

describe("assertParakeetCatalog", () => {
  const valid = structuredClone(PARAKEET_CATALOG);

  it("accepts the shipped catalog", () => {
    expect(() => assertParakeetCatalog(valid)).not.toThrow();
  });

  it("refuses a file with no digest — a transfer it cannot check is not downloadable", () => {
    const broken = structuredClone(valid) as unknown as { files: Record<string, unknown>[] };
    delete broken.files[0]!.sha256;
    expect(() => assertParakeetCatalog(broken)).toThrow(/sha256/);
  });

  it("refuses a file name that could leave the model directory", () => {
    const broken = structuredClone(valid);
    broken.files[3]!.file = "../tokens.txt";
    expect(() => assertParakeetCatalog(broken)).toThrow(/file/);
  });

  it("refuses an unpinned revision", () => {
    const broken = structuredClone(valid);
    broken.source.revision = "main";
    expect(() => assertParakeetCatalog(broken)).toThrow(/revision/);
  });
});
