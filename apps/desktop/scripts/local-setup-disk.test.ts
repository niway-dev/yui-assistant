import { describe, expect, it } from "vitest";
import type { stat } from "node:fs/promises";
import { join } from "node:path";
import type { ModelEntry } from "../src/shared/models/catalog";
import type { ParakeetCatalog } from "../src/shared/models/parakeet-catalog";
import {
  DISK_SPACE_MIN_MARGIN_BYTES,
  collectSetupArtifacts,
  describeSetupDiskRefusal,
  formatGigabytes,
  planSetupDiskSpace,
  type SetupArtifact,
} from "./local-setup-disk";

const GIB = 1024 ** 3;

const artifact = (overrides: Partial<SetupArtifact> = {}): SetupArtifact => ({
  name: "model",
  path: "/u/models/llm/model.gguf",
  bytes: 3_000_000_000,
  existingPartialBytes: 0,
  ...overrides,
});

describe("planSetupDiskSpace", () => {
  it("needs nothing, margin included, when everything is already installed", () => {
    const plan = planSetupDiskSpace([], 0);
    expect(plan).toEqual({
      artifacts: [],
      marginBytes: 0,
      requiredBytes: 0,
      freeBytes: 0,
      fits: true,
    });
  });

  it("fits at exactly the required amount and refuses one byte under", () => {
    const required = 3_000_000_000 + DISK_SPACE_MIN_MARGIN_BYTES;
    expect(planSetupDiskSpace([artifact()], required).fits).toBe(true);
    expect(planSetupDiskSpace([artifact()], required - 1).fits).toBe(false);
  });

  it("applies one margin to the whole run, not one per artifact", () => {
    // Two small artifacts: 10% of their sum is under 1 GiB, so the margin is
    // the 1 GiB floor once — never 2 GiB.
    const plan = planSetupDiskSpace(
      [artifact({ bytes: 500_000_000 }), artifact({ name: "weights", bytes: 670_000_000 })],
      0,
    );
    expect(plan.marginBytes).toBe(GIB);
    expect(plan.requiredBytes).toBe(1_170_000_000 + GIB);
  });

  it("scales the margin to 10% once the total is large enough", () => {
    const plan = planSetupDiskSpace([artifact({ bytes: 20 * GIB })], 0);
    expect(plan.marginBytes).toBe(2 * GIB);
  });

  it("credits a resumable partial but still margins on the full size", () => {
    const plan = planSetupDiskSpace(
      [artifact({ bytes: 3_000_000_000, existingPartialBytes: 1_000_000_000 })],
      0,
    );
    expect(plan.requiredBytes).toBe(2_000_000_000 + GIB);
  });
});

describe("describeSetupDiskRefusal", () => {
  it("names each artifact, the required and free amounts, the shortfall and the path", () => {
    const plan = planSetupDiskSpace(
      [
        artifact({ name: "qwen3.5-4b", bytes: 3_010_000_000, existingPartialBytes: 1_000_000_000 }),
        artifact({ name: "parakeet", path: "/u/models/parakeet/p", bytes: 670_000_000 }),
      ],
      2_000_000_000,
    );
    const message = describeSetupDiskRefusal(plan, "/u");
    expect(message).toContain("volume holding /u");
    expect(message).toContain(`Needs ${formatGigabytes(plan.requiredBytes)}`);
    expect(message).toContain("2.00 GB free");
    expect(message).toContain(
      "qwen3.5-4b: 2.01 GB (1.00 GB already downloaded) -> /u/models/llm/model.gguf",
    );
    expect(message).toContain("parakeet: 0.67 GB -> /u/models/parakeet/p");
    expect(message).toContain(
      `Free at least ${formatGigabytes(plan.requiredBytes - 2_000_000_000)}`,
    );
    expect(message).toContain("Nothing was downloaded.");
  });
});

describe("collectSetupArtifacts", () => {
  const llm: Extract<ModelEntry, { verified: true }> = {
    id: "qwen3.5-4b",
    file: "qwen.gguf",
    languages: ["*"],
    runtime: "b10865",
    license: "Apache-2.0",
    accepts: ["text"],
    verified: true,
    bytes: 3_000_000_000,
    sha256: "0".repeat(64),
  };
  const parakeet: ParakeetCatalog = {
    id: "parakeet-tdt-0.6b-v3-int8",
    directory: "parakeet-tdt-0.6b-v3-int8",
    source: { repository: "r/p", revision: "a".repeat(40) },
    license: "CC-BY-4.0",
    files: [
      { file: "encoder.int8.onnx", bytes: 650_000_000, sha256: "1".repeat(64) },
      { file: "decoder.int8.onnx", bytes: 12_000_000, sha256: "2".repeat(64) },
      { file: "tokens.txt", bytes: 90_000, sha256: "3".repeat(64) },
    ],
  };
  const llmTarget = "/u/models/llm/qwen.gguf";
  const parakeetDirectory = "/u/models/parakeet/parakeet-tdt-0.6b-v3-int8";

  /** A fake disk: path -> size. Anything else is ENOENT, like a real `stat`. */
  const fakeStat = (files: Record<string, number>): typeof stat =>
    (async (path: string) => {
      const size = files[path];
      if (size === undefined) {
        throw Object.assign(new Error(`ENOENT: ${path}`), { code: "ENOENT" });
      }
      return { size } as Awaited<ReturnType<typeof stat>>;
    }) as unknown as typeof stat;

  const collect = (files: Record<string, number>, llmFromLocalFile = false) =>
    collectSetupArtifacts({
      llm,
      llmTarget,
      llmFromLocalFile,
      parakeet,
      parakeetDirectory,
      statImpl: fakeStat(files),
    });

  it("lists both the language model and the checkpoint on a fresh machine", async () => {
    await expect(collect({})).resolves.toEqual([
      { name: "qwen3.5-4b", path: llmTarget, bytes: 3_000_000_000, existingPartialBytes: 0 },
      {
        name: "parakeet-tdt-0.6b-v3-int8",
        path: parakeetDirectory,
        bytes: 662_090_000,
        existingPartialBytes: 0,
      },
    ]);
  });

  it("lists nothing when every file is already in place", async () => {
    await expect(
      collect({
        [llmTarget]: 3_000_000_000,
        [join(parakeetDirectory, "encoder.int8.onnx")]: 650_000_000,
        [join(parakeetDirectory, "decoder.int8.onnx")]: 12_000_000,
        [join(parakeetDirectory, "tokens.txt")]: 90_000,
      }),
    ).resolves.toEqual([]);
  });

  it("counts only the checkpoint files still missing, since the script fetches per file", async () => {
    const artifacts = await collect({
      [llmTarget]: 3_000_000_000,
      [join(parakeetDirectory, "encoder.int8.onnx")]: 650_000_000,
    });
    expect(artifacts).toEqual([
      {
        name: "parakeet-tdt-0.6b-v3-int8",
        path: parakeetDirectory,
        bytes: 12_090_000,
        existingPartialBytes: 0,
      },
    ]);
  });

  it("credits a resumable language-model partial, capped at the catalog size", async () => {
    const [resumed] = await collect({ [`${llmTarget}.partial`]: 1_000_000_000 });
    expect(resumed?.existingPartialBytes).toBe(1_000_000_000);
    const [oversized] = await collect({ [`${llmTarget}.partial`]: 9_000_000_000 });
    expect(oversized?.existingPartialBytes).toBe(3_000_000_000);
  });

  it("needs the full size for --llm-file even when a partial exists, because it copies", async () => {
    const [copied] = await collect({ [`${llmTarget}.partial`]: 1_000_000_000 }, true);
    expect(copied?.existingPartialBytes).toBe(0);
    expect(copied?.bytes).toBe(3_000_000_000);
  });

  it("treats a target of the wrong size as still to be fetched", async () => {
    // The installer re-verifies the hash and refuses the mismatch itself;
    // the plan only has to not pretend the room is already taken correctly.
    const [llmArtifact] = await collect({ [llmTarget]: 10 });
    expect(llmArtifact?.name).toBe("qwen3.5-4b");
  });
});
