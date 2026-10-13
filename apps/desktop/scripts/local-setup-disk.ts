import { stat } from "node:fs/promises";
import { join } from "node:path";
import {
  DISK_SPACE_MIN_MARGIN_BYTES,
  downloadMargin,
  requiredDiskSpaceBytes,
} from "../src/main/models/disk-space";
import type { ModelEntry } from "../src/shared/models/catalog";
import { type ParakeetCatalog } from "../src/shared/models/parakeet-catalog";

/**
 * The disk-space gate for `setup:local` (`docs/specs/2026-09-21-local-usability-roadmap.md`
 * §1, "Disk-space check", the `setup:local` bullet): refuse before any
 * network or build work when the artifacts still to be fetched would not fit
 * on the volume that holds `userData`.
 *
 * Same formula as the in-app downloads (`disk-space.ts`), applied once to
 * every selected artifact together rather than once per artifact — one
 * margin for the whole run, not one per file. `collectSetupArtifacts` is the
 * only piece that touches the filesystem; the plan and its message are pure
 * so the boundaries are unit-testable without a real disk.
 *
 * Not counted, on purpose: the engines. The sherpa-onnx release archive is
 * ~18 MB, well inside the 1 GiB minimum margin, and the llama.cpp source
 * build works in `mktemp -d` (usually another volume) with a footprint the
 * roadmap defers until it is measured.
 */

export interface SetupArtifact {
  /** Human-readable, named in the refusal: the catalog id or checkpoint id. */
  name: string;
  /** Where the artifact lands, so the message says which path needs the room. */
  path: string;
  /** Bytes the artifact occupies once installed. */
  bytes: number;
  /** Bytes already on disk that the install reuses in place (a resumable `.partial`). */
  existingPartialBytes: number;
}

export interface SetupDiskPlan {
  artifacts: SetupArtifact[];
  /** `max(1 GiB, 10%)` of the artifacts' total — 0 when there is nothing to fetch. */
  marginBytes: number;
  requiredBytes: number;
  freeBytes: number;
  fits: boolean;
}

/**
 * Nothing to fetch needs nothing, margin included: a machine that is already
 * set up must never be refused for being nearly full.
 */
export function planSetupDiskSpace(
  artifacts: readonly SetupArtifact[],
  freeBytes: number,
): SetupDiskPlan {
  if (artifacts.length === 0) {
    return { artifacts: [], marginBytes: 0, requiredBytes: 0, freeBytes, fits: true };
  }
  const totalBytes = artifacts.reduce((sum, artifact) => sum + artifact.bytes, 0);
  const partialBytes = artifacts.reduce((sum, artifact) => sum + artifact.existingPartialBytes, 0);
  const requiredBytes = requiredDiskSpaceBytes(totalBytes, partialBytes);
  return {
    artifacts: [...artifacts],
    marginBytes: downloadMargin(totalBytes),
    requiredBytes,
    freeBytes,
    fits: freeBytes >= requiredBytes,
  };
}

/** Decimal gigabytes, the unit the catalog tables and Finder both use. */
export function formatGigabytes(bytes: number): string {
  return `${(bytes / 1e9).toFixed(2)} GB`;
}

/** The refusal, one line per artifact: name, what is still to fetch, and where it goes. */
export function describeSetupDiskRefusal(plan: SetupDiskPlan, volumePath: string): string {
  const lines = plan.artifacts.map((artifact) => {
    const remaining = Math.max(0, artifact.bytes - artifact.existingPartialBytes);
    const resumed =
      artifact.existingPartialBytes > 0
        ? ` (${formatGigabytes(artifact.existingPartialBytes)} already downloaded)`
        : "";
    return `  ${artifact.name}: ${formatGigabytes(remaining)}${resumed} -> ${artifact.path}`;
  });
  const shortfall = plan.requiredBytes - plan.freeBytes;
  return [
    `Not enough free disk space for local setup on the volume holding ${volumePath}.`,
    `Needs ${formatGigabytes(plan.requiredBytes)} (${formatGigabytes(plan.marginBytes)} of that is margin), ${formatGigabytes(plan.freeBytes)} free.`,
    ...lines,
    `Free at least ${formatGigabytes(shortfall)} on that volume and retry. Nothing was downloaded.`,
  ].join("\n");
}

export interface CollectSetupArtifactsOptions {
  /** The language model `setup:local` was asked for, already narrowed to a verified entry. */
  llm: Extract<ModelEntry, { verified: true }>;
  /** Where `llamaModelPath` puts it. */
  llmTarget: string;
  /** `--llm-file`: the GGUF is copied, so the whole file needs fresh room even if a `.partial` exists. */
  llmFromLocalFile: boolean;
  parakeet: ParakeetCatalog;
  /** `parakeetModelDirectory(userData)`. */
  parakeetDirectory: string;
  /** Injected so tests never read a real disk. */
  statImpl?: typeof stat;
}

async function sizeOf(path: string, statImpl: typeof stat): Promise<number | null> {
  try {
    return (await statImpl(path)).size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * What `setup:local` would still download, mirroring each installer's own
 * "already there" test so the two cannot disagree:
 *
 * - The language model counts when the target is absent or not its catalog
 *   size (the installer then re-verifies the hash and refuses a mismatch
 *   itself). A `.partial` resumes through `curl --continue-at`, so its bytes
 *   are reused — unless `--llm-file` copies a local GGUF, which needs the
 *   full size regardless.
 * - The Parakeet checkpoint counts each file `setup-local-sherpa.sh` would
 *   fetch: the ones not present in the model directory. That script does not
 *   resume, so no partial is credited.
 */
export async function collectSetupArtifacts(
  options: CollectSetupArtifactsOptions,
): Promise<SetupArtifact[]> {
  const statImpl = options.statImpl ?? stat;
  const artifacts: SetupArtifact[] = [];

  const { llm } = options;
  if ((await sizeOf(options.llmTarget, statImpl)) !== llm.bytes) {
    const partial = options.llmFromLocalFile
      ? 0
      : Math.min(llm.bytes, (await sizeOf(`${options.llmTarget}.partial`, statImpl)) ?? 0);
    artifacts.push({
      name: llm.id,
      path: options.llmTarget,
      bytes: llm.bytes,
      existingPartialBytes: partial,
    });
  }

  let parakeetBytes = 0;
  for (const file of options.parakeet.files) {
    if ((await sizeOf(join(options.parakeetDirectory, file.file), statImpl)) === null) {
      parakeetBytes += file.bytes;
    }
  }
  if (parakeetBytes > 0) {
    artifacts.push({
      name: options.parakeet.id,
      path: options.parakeetDirectory,
      bytes: parakeetBytes,
      existingPartialBytes: 0,
    });
  }

  return artifacts;
}

export { DISK_SPACE_MIN_MARGIN_BYTES };
