/**
 * One-time, comparison-based migration (spec 2026-09-11 §8): a profile whose
 * body is exactly the pre-2026-09-11 seed would otherwise carry that seed's
 * "listen quietly, keep it short" posture into the new layered prompt as the
 * profile's own instructions. Anything the person edited is never touched.
 * Idempotent: a migrated profile no longer matches the legacy text.
 */
import { LEGACY_BASE_INSTRUCTIONS_V1, PROFILE_INSTRUCTIONS_SEED } from "./base-instructions";
import { listProfiles, readProfileDocument, writeProfileDocument } from "./profile";

export async function migrateLegacySeedInstructions(
  profilesRoot: string,
): Promise<{ migrated: string[] }> {
  const migrated: string[] = [];
  const legacy = LEGACY_BASE_INSTRUCTIONS_V1.trim();
  for (const summary of await listProfiles(profilesRoot)) {
    const doc = await readProfileDocument(profilesRoot, summary.slug);
    if (!doc || doc.instructions.trim() !== legacy) continue;
    const { slug, revision, ...fields } = doc;
    await writeProfileDocument(
      profilesRoot,
      slug,
      { ...fields, instructions: PROFILE_INSTRUCTIONS_SEED },
      revision,
    );
    migrated.push(slug);
  }
  return { migrated };
}
