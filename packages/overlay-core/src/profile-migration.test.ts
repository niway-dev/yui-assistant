import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LEGACY_BASE_INSTRUCTIONS_V1, PROFILE_INSTRUCTIONS_SEED } from "./base-instructions";
import { createProfile, readProfileDocument } from "./profile";
import { migrateLegacySeedInstructions } from "./profile-migration";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "profile-migration-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("migrateLegacySeedInstructions", () => {
  it("replaces an unmodified legacy seed, leaves edited and new bodies alone, and is idempotent", async () => {
    const legacy = await createProfile(root, {
      name: "Legacy",
      instructions: LEGACY_BASE_INSTRUCTIONS_V1,
    });
    const trailing = await createProfile(root, {
      name: "Trailing",
      instructions: `${LEGACY_BASE_INSTRUCTIONS_V1}\n\n`,
    });
    const edited = await createProfile(root, {
      name: "Edited",
      instructions: `${LEGACY_BASE_INSTRUCTIONS_V1}\nAlways answer in Spanish.`,
    });
    const fresh = await createProfile(root, { name: "Fresh" });

    const first = await migrateLegacySeedInstructions(root);
    expect(first.migrated.sort()).toEqual([legacy.slug, trailing.slug].sort());
    expect((await readProfileDocument(root, legacy.slug))?.instructions).toBe(
      PROFILE_INSTRUCTIONS_SEED,
    );
    expect((await readProfileDocument(root, edited.slug))?.instructions).toBe(
      `${LEGACY_BASE_INSTRUCTIONS_V1}\nAlways answer in Spanish.`,
    );
    expect((await readProfileDocument(root, fresh.slug))?.instructions).toBe(
      PROFILE_INSTRUCTIONS_SEED,
    );

    const second = await migrateLegacySeedInstructions(root);
    expect(second.migrated).toEqual([]);
  });

  it("preserves name, confidential, model and unknown frontmatter lines", async () => {
    const p = await createProfile(root, {
      name: "Keep",
      confidential: true,
      model: "gemini-2.5-pro",
      instructions: LEGACY_BASE_INSTRUCTIONS_V1,
    });
    await migrateLegacySeedInstructions(root);
    const doc = await readProfileDocument(root, p.slug);
    expect(doc).toMatchObject({ name: "Keep", confidential: true, model: "gemini-2.5-pro" });
  });
});
