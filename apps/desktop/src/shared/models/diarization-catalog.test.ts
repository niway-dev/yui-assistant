import { describe, expect, it } from "vitest";
import {
  assertDiarizationCatalog,
  DIARIZATION_CATALOG,
  diarizationFileByRole,
  diarizationTotalBytes,
  type DiarizationCatalog,
} from "./diarization-catalog";

describe("DIARIZATION_CATALOG", () => {
  it("lists the embedding and segmentation files with measured sizes and digests", () => {
    expect(DIARIZATION_CATALOG.id).toBe("sherpa-diarization-v1");
    expect(DIARIZATION_CATALOG.directory).toBe("sherpa-diarization-v1");
    expect(DIARIZATION_CATALOG.files.map((f) => f.role)).toEqual(["embedding", "segmentation"]);
    for (const file of DIARIZATION_CATALOG.files) {
      expect(file.bytes).toBeGreaterThan(0);
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(file.url).toMatch(/^https:\/\//);
    }
  });

  it("sums the files for the size a person agrees to download", () => {
    expect(diarizationTotalBytes(DIARIZATION_CATALOG)).toBe(29_821_671);
  });

  it("resolves each file by role", () => {
    const embedding = diarizationFileByRole(DIARIZATION_CATALOG, "embedding");
    expect(embedding.file).toBe("3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx");
    expect(embedding.license).toBe("Apache-2.0");
    const segmentation = diarizationFileByRole(DIARIZATION_CATALOG, "segmentation");
    expect(segmentation.file).toBe("pyannote-segmentation-3-0.int8.onnx");
    expect(segmentation.license).toBe("MIT");
  });

  it("keeps the upstream release tag spelling for the embedding model URL", () => {
    expect(diarizationFileByRole(DIARIZATION_CATALOG, "embedding").url).toContain(
      "/speaker-recongition-models/",
    );
  });
});

describe("diarizationFileByRole", () => {
  it("throws when the requested role is absent", () => {
    const catalog: DiarizationCatalog = {
      ...structuredClone(DIARIZATION_CATALOG),
      files: [structuredClone(DIARIZATION_CATALOG.files[0]!)],
    };
    expect(() => diarizationFileByRole(catalog, "segmentation")).toThrow(
      /diarization-catalog: missing segmentation file/,
    );
  });
});

describe("assertDiarizationCatalog", () => {
  const valid = structuredClone(DIARIZATION_CATALOG);

  it("accepts the shipped catalog", () => {
    expect(() => assertDiarizationCatalog(valid)).not.toThrow();
  });

  it("rejects non-object catalogs", () => {
    expect(() => assertDiarizationCatalog(null)).toThrow(/diarization-catalog: invalid catalog/);
    expect(() => assertDiarizationCatalog([])).toThrow(/diarization-catalog: invalid catalog/);
    expect(() => assertDiarizationCatalog("catalog")).toThrow(
      /diarization-catalog: invalid catalog/,
    );
  });

  it("rejects a missing or empty id", () => {
    const broken = structuredClone(valid) as unknown as Record<string, unknown>;
    broken.id = "";
    expect(() => assertDiarizationCatalog(broken)).toThrow(/diarization-catalog: invalid id/);
  });

  it("rejects an unsafe directory name", () => {
    const broken = structuredClone(valid);
    broken.directory = "../escape";
    expect(() => assertDiarizationCatalog(broken)).toThrow(
      /diarization-catalog: invalid directory/,
    );
  });

  it("rejects an empty files list", () => {
    const broken = structuredClone(valid);
    broken.files = [];
    expect(() => assertDiarizationCatalog(broken)).toThrow(/diarization-catalog: invalid files/);
  });

  it("rejects an unknown role", () => {
    const broken = structuredClone(valid) as unknown as { files: Record<string, unknown>[] };
    broken.files[0]!.role = "unknown";
    expect(() => assertDiarizationCatalog(broken)).toThrow(/diarization-catalog: invalid role/);
  });

  it("rejects duplicate roles", () => {
    const broken = structuredClone(valid);
    broken.files[1]!.role = "embedding";
    expect(() => assertDiarizationCatalog(broken)).toThrow(/duplicate role embedding/);
  });

  it("rejects a file name that could leave the model directory", () => {
    const broken = structuredClone(valid);
    broken.files[0]!.file = "../model.onnx";
    expect(() => assertDiarizationCatalog(broken)).toThrow(/diarization-catalog: invalid file/);
  });

  it("rejects a non-HTTPS URL", () => {
    const broken = structuredClone(valid);
    broken.files[0]!.url = "http://example.com/model.onnx";
    expect(() => assertDiarizationCatalog(broken)).toThrow(/diarization-catalog: invalid url/);
  });

  it("rejects non-positive, fractional or unsafe byte sizes", () => {
    for (const bytes of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "12"]) {
      const broken = structuredClone(valid) as unknown as { files: Record<string, unknown>[] };
      broken.files[0]!.bytes = bytes;
      expect(() => assertDiarizationCatalog(broken)).toThrow(/diarization-catalog: invalid bytes/);
    }
  });

  it("rejects a missing or malformed digest", () => {
    const broken = structuredClone(valid) as unknown as { files: Record<string, unknown>[] };
    delete broken.files[0]!.sha256;
    expect(() => assertDiarizationCatalog(broken)).toThrow(/diarization-catalog: invalid sha256/);
    broken.files[0]!.sha256 = "ABC";
    expect(() => assertDiarizationCatalog(broken)).toThrow(/diarization-catalog: invalid sha256/);
  });

  it("rejects a missing license", () => {
    const broken = structuredClone(valid);
    broken.files[0]!.license = "";
    expect(() => assertDiarizationCatalog(broken)).toThrow(/diarization-catalog: invalid license/);
  });

  it("requires both the embedding and segmentation roles", () => {
    const missingSegmentation = structuredClone(valid);
    missingSegmentation.files = [missingSegmentation.files[0]!];
    expect(() => assertDiarizationCatalog(missingSegmentation)).toThrow(
      /diarization-catalog: missing segmentation file/,
    );

    const missingEmbedding = structuredClone(valid);
    missingEmbedding.files = [missingEmbedding.files[1]!];
    expect(() => assertDiarizationCatalog(missingEmbedding)).toThrow(
      /diarization-catalog: missing embedding file/,
    );
  });
});
