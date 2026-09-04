/**
 * First-run bootstrap: seeds the two default profiles D7/`09-reimplementation-reference.md`
 * §5 name — `interview` and `meeting` — the first time the app runs against
 * a given `profilesRoot`. Idempotent: a profile already present (by slug) is
 * left completely untouched, so this is safe to call unconditionally on
 * every launch (`apps/desktop`'s `bootstrap()` does exactly that).
 */

import { createProfile, profileExists, type RevisionedProfileDocument } from "./profile";

export interface DefaultProfileSeed {
  slug: string;
  displayName: string;
}

/** `deriveProfileSlug(displayName)` must equal `slug` for each entry — pinned by a test in bootstrap.test.ts. */
export const DEFAULT_PROFILE_SEEDS: readonly DefaultProfileSeed[] = [
  { slug: "interview", displayName: "Interview" },
  { slug: "meeting", displayName: "Meeting" },
];

export interface BootstrapResult {
  /** Slugs actually created this call — empty on every call after the first. */
  created: string[];
  profiles: RevisionedProfileDocument[];
}

export async function bootstrapDefaultProfiles(profilesRoot: string): Promise<BootstrapResult> {
  const created: string[] = [];
  const profiles: RevisionedProfileDocument[] = [];

  for (const seed of DEFAULT_PROFILE_SEEDS) {
    if (await profileExists(profilesRoot, seed.slug)) continue;
    const profile = await createProfile(profilesRoot, { name: seed.displayName });
    created.push(seed.slug);
    profiles.push(profile);
  }

  return { created, profiles };
}
